// Self-hosted repo media endpoint. Implements Tina's backend media contract
// (list/upload/delete) against the GitHub Contents API so the admin's custom
// media store (tina/media-store.ts) can keep media in the git repo — same role
// as the official backend media handlers (S3/Cloudinary), but git-backed.
// Files land in public/uploads/<name> on the configured branch; Cloudflare
// rebuilds and serves them as static assets at /uploads/<name>.
import express from "express";
import { getServerSession } from "next-auth/next";
import {
  ALLOWED_MEDIA_MIME,
  MAX_MEDIA_BYTES,
  decodeDataUrl,
  repoMediaPath,
  safeFilename,
  shortHash,
  uniqueName,
} from "../tina/media-helpers";
import type { TinaAuthJSOptions } from "tinacms-authjs";

// Required at startup: a broken media configuration should fail the container
// loudly instead of erroring per-request later.
const OWNER = requireEnvMedia("GITHUB_OWNER");
const REPO = requireEnvMedia("GITHUB_REPO");
const BRANCH = requireEnvMedia("GITHUB_BRANCH");
const PAT = requireEnvMedia("GITHUB_PERSONAL_ACCESS_TOKEN");

const GITHUB_API = "https://api.github.com";
// Upper bound for JSON bodies (base64 uploads ~1.37x raw size).
const JSON_LIMIT = "20mb";

type AuthOptions = ReturnType<typeof TinaAuthJSOptions>;

// Installed under /api/tina; asserts ownership of any /media* URL and answers
// it, otherwise falls through to Tina's catch-all handler.
export function initMedia(
  authOptions: AuthOptions,
): express.RequestHandler {
  const jsonParser = express.json({ limit: JSON_LIMIT });
  const router = mediaRouter(authOptions);
  return (req, res, next) => {
    jsonParser(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      router(req, res, next);
    });
  };
}

function requireEnvMedia(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function mediaRouter(authOptions: AuthOptions): express.RequestHandler {
  return async (req, res, next) => {
    if (!/^\/media/.test(req.url)) {
      next();
      return;
    }
    // Same authorization as every other Tina route: an Auth.js session with
    // the "user" role. Anonymous or guest requests are rejected outright.
    const session = await getServerSession(req, res, authOptions);
    // Session user carries role from TinaAuthJSOptions' jwt callback; the
    // default NextAuth user type omits it.
    const role = (session?.user as { role?: string } | undefined)?.role;
    if (role !== "user") {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    try {
      switch (req.method) {
        case "GET":
          await list(req, res);
          return;
        case "POST":
          await upload(req, res);
          return;
        case "DELETE":
          await remove(req, res);
          return;
        default:
          res.status(405).end();
      }
    } catch (err) {
      console.error("[tina-backend] media error", err);
      if (!res.headersSent) {
        res.status(500).json({ error: "media operation failed" });
      }
    }
  };
}

// GET /media?directory=<dir> — one flat Contents API listing of the media root.
async function list(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const directory = String(req.query.directory ?? "");
  const path = repoMediaPath(directory);
  const result = await github("GET", `/contents/${path}`);
  if (result === GITHUB_NOT_FOUND) {
    res.json({ items: [] });
    return;
  }
  if (!Array.isArray(result)) {
    throw new Error(`Unexpected contents response for ${path}`);
  }
  res.json({
    items: result
      .filter((entry) => entry.type === "file")
      .map((entry) => ({
        id: entry.sha,
        type: "file",
        // Flat media root (repoMediaPath rejects subdirectories), so every
        // item's manager directory is the media root itself.
        directory: "",
        filename: entry.name,
        // Public preview URL for the admin's thumbnail grid.
        src: entry.download_url,
      })),
  });
}

// POST /media — body { directory, filename, dataUrl }. Commits the file and
// returns its final media object. Name collisions are resolved by auto-rename
// with a content-hash suffix, so uploads never silently overwrite assets.
async function upload(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const { directory, filename, dataUrl } = req.body ?? {};
  if (typeof directory !== "string" || typeof dataUrl !== "string") {
    res.status(400).json({ error: "directory and dataUrl are required" });
    return;
  }
  const data = decodeDataUrl(dataUrl);
  if (data.bytes.length > MAX_MEDIA_BYTES) {
    res.status(413).json({ error: "file exceeds 10 MB" });
    return;
  }
  if (!ALLOWED_MEDIA_MIME.test(data.mime)) {
    res.status(415).json({ error: `type not allowed: ${data.mime}` });
    return;
  }
  let name = uniqueName(String(filename), "");
  const path = repoMediaPath(directory, name);
  let finalName = name;
  let finalPath = path;
  try {
    await commitPut(finalPath, data.bytes, `media: add ${name}`);
  } catch (error) {
    // GitHub returns 422 for an existing file when no sha is supplied; retry
    // once under a content-hash-suffixed name instead of overwriting.
    if (error !== GITHUB_UNPROCESSABLE) throw error;
    finalName = uniqueName(name, shortHash(data.bytes));
    finalPath = repoMediaPath(directory, finalName);
    await commitPut(
      finalPath,
      data.bytes,
      `media: add ${finalName} (${name} already taken)`,
    );
  }
  res.json({
    id: finalPath,
    type: "file",
    directory: "",
    filename: finalName,
    // Relative src keeps stored content portable; the site serves /uploads/*.
    src: `/uploads/${finalName}`,
  });
}

// DELETE /media — body { directory, filename }. Resolves the sha first (the
// Contents API requires it) and then removes the file.
async function remove(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const { directory, filename } = req.body ?? {};
  if (typeof directory !== "string" || typeof filename !== "string") {
    res.status(400).json({ error: "directory and filename are required" });
    return;
  }
  const path = repoMediaPath(directory, safeFilename(filename));
  const entry = await github("GET", `/contents/${path}`);
  if (entry === GITHUB_NOT_FOUND || Array.isArray(entry)) {
    res.status(404).json({ error: "file not found" });
    return;
  }
  await github("DELETE", `/contents/${path}`, {
    message: `media: delete ${path.split("/").pop()}`,
    sha: entry.sha,
    branch: BRANCH,
  });
  res.json({ success: true });
}

async function commitPut(
  path: string,
  data: Uint8Array,
  message: string,
): Promise<void> {
  await github("PUT", `/contents/${path}`, {
    message,
    content: Buffer.from(data).toString("base64"),
    branch: BRANCH,
  });
}

// Status markers: the wrapper throws these for non-2xx GitHub responses.
const GITHUB_NOT_FOUND = Symbol("404");
const GITHUB_UNPROCESSABLE = Symbol("422");

// Thin Contents API wrapper; throws the numeric status for non-2xx responses
// (404/422 are mapped to symbols so callers can branch on them explicitly).
async function github(
  method: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<any> {
  const response = await fetch(`${GITHUB_API}/repos/${OWNER}/${REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${PAT}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 404) return GITHUB_NOT_FOUND;
  if (response.status === 422) return GITHUB_UNPROCESSABLE;
  if (!response.ok) {
    // Never echo the request payload (contains the PAT-authorized call, not
    // secrets, but leak-free error logs keep incidents cheap).
    throw new Error(`GitHub ${response.status} for ${method} ${path}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

type GITHUB_NOT_FOUND = typeof GITHUB_NOT_FOUND;
