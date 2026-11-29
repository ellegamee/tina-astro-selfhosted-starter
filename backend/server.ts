import cookieParser from "cookie-parser";
import express from "express";
import { TinaNodeBackend } from "@tinacms/datalayer";
import {
  AuthJsBackendAuthProvider,
  TinaAuthJSOptions,
  TinaCredentialsProvider,
} from "tinacms-authjs";
import databaseClient from "../tina/__generated__/databaseClient";
import { initMedia } from "./media";
import { initSearch } from "./search";

// Self-hosted Tina backend: wraps Tina's official Node handler (GraphQL +
// Auth.js auth endpoints) in a plain HTTP server. The static site itself is
// served separately by Cloudflare; this container only exposes /api/tina/*.
// Secrets (NEXTAUTH_SECRET, GitHub PAT, Mongo URI) come from the environment
// via docker compose env_file — never hardcoded.

const basePath = "/api/tina";
// The Tina build writes the admin SPA and uploaded media under public/.
const PUBLIC_FOLDER = "public";

// Shared Auth.js options: used both by Tina's route handler and by the media
// endpoint's session check, so authorization stays consistent across routes.
const authOptions = TinaAuthJSOptions({
  databaseClient,
  secret: requireEnv("NEXTAUTH_SECRET"),
  providers: [TinaCredentialsProvider({ databaseClient })],
});

const tinaHandler = TinaNodeBackend({
  authProvider: AuthJsBackendAuthProvider({ authOptions }),
  databaseClient,
});

const app = express();

app.disable("x-powered-by");

// Serve the Tina admin SPA (generated into public/admin by the boot indexing
// step) so editing works at <backend-host>/admin/ even with no public site.
// Boot indexing regenerates this on every container start, including new
// content.
app.use("/admin", express.static(PUBLIC_FOLDER + "/admin"));

// Tina's handler (NextAuth.js) reads req.cookies and expects a pre-parsed
// req.body. Next.js does both automatically; on Express we must supply
// cookie-parser (both json and urlencoded logs come from the admin client).
// The search index can only be built once Mongo is reachable, so build it
// before opening the port. It is rebuilt from git on every container start.
const searchHandler = await initSearch();

// Search routes must be registered before Tina's catch-all handler, which
// would otherwise try to interpret /searchIndex as a GraphQL action.
app.use(basePath, express.json({ limit: "50mb" }), searchHandler);

// Repo-media endpoint; registered before Tina's catch-all like search.
app.use(basePath, cookieParser(), initMedia(authOptions));

app.use(
  basePath,
  cookieParser(),
  express.json({ limit: "50mb" }),
  express.urlencoded({ limit: "50mb", extended: false }),
  async (req: express.Request, res: express.Response) => {
    // Mounted under basePath, Express strips the prefix; Tina's handler
    // routes on the full /api/tina/<action> URL, so restore it.
    req.url = basePath + req.url;
    // Express 5 makes req.query a read-only getter, but Tina's Auth.js
    // handler assigns req.query.nextauth — so expose it as a plain object.
    Object.defineProperty(req, "query", { value: { ...req.query }, writable: true });
    try {
      await tinaHandler(req, res);
    } catch (err) {
      console.error("[tina-backend] unhandled error", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.write(JSON.stringify({ error: "internal error" }));
        res.end();
      }
    }
  },
);

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`[tina-backend] listening on :${port} (basePath ${basePath})`);
});

// Shutdown cleanly so `docker stop` is fast.
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
