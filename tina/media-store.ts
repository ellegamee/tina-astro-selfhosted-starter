// Custom client-side media store for self-hosted Tina. Implements Tina's
// MediaStore contract on top of the backend's /api/tina/media endpoint
// (backend/media.ts), which commits files to git — keeping repo-based media
// while self-hosting (stock repo media needs TinaCloud).
//
// Local dev uses the exact same store but talks to the Tina dev server's own
// /media endpoints (list/upload/delete), which the stock store would also use
// — except the stock store refuses to run when the admin's content API is a
// custom URL (e.g. https://<project>.ddev.site/graphql): Tina classifies that
// as "unsupported self-hosted repo media" because the client is not a local
// client (parseURL only treats localhost:* as local). Using the custom store
// in both modes avoids that dead end entirely.
import { MAX_MEDIA_BYTES, bytesToBase64 } from "./media-helpers";

// Minimal structural types for Tina's MediaStore contract. The canonical
// interfaces live in Tina's internal @tinacms/toolkit, which is not exposed as
// a package import from this repo; matching the exported parent types keeps
// this file dependency-light.
interface Media {
  type: "file" | "dir";
  id: string;
  filename: string;
  directory: string;
  src?: string;
}
interface MediaList {
  items: Media[];
  nextOffset?: string | number;
}
interface MediaListOptions {
  directory?: string;
  limit?: number;
}
interface MediaUploadOptions {
  directory: string;
  file: File;
}
interface MediaStore {
  accept: string;
  maxSize?: number;
  persist(files: MediaUploadOptions[]): Promise<Media[]>;
  delete(media: Media): Promise<void>;
  list(options?: MediaListOptions): Promise<MediaList>;
  parse?(media: Media): string;
}

// Base URL for media requests. The admin is served by the same backend that
// exposes the content API, so same-origin is always correct; the env override
// covers exotic setups (proxy with a separate content host).
function contentApiUrl(): string {
  // The config is also evaluated in Node (Tina CLI, backend datalayer boot),
  // where there is no window and the env var is always set.
  return (
    process.env.TINA_PUBLIC_CONTENT_API_URL ??
    `${typeof window === "undefined" ? "" : window.location.origin}/api/tina/graphql`
  );
}
const CONTENT_API_URL = contentApiUrl();
// Strip the GraphQL path segment (/graphql locally, /gql on Express backend)
// to get the API root that media requests hang off.
const MEDIA_API = CONTENT_API_URL.replace(/\/(gql|graphql)\/?$/, "");

// True when this bundle was built for local dev (DDEV sets it to 'true'; the
// backend Docker build forces 'false'). Decides which endpoints media
// requests hit — see the class doc comment.
const IS_LOCAL = process.env.TINA_PUBLIC_IS_LOCAL !== "false";
// With only `loadCustomStore` in media config (Tina's admin prefers
// `media.tina` over it when both are set, breaking the admin), the dev
// server's /media endpoints are rooted at the repo root instead of
// public/uploads. Prefix every local /media path with this base so media
// stays under public/uploads, and rewrite returned src values back to
// the publicly served /uploads/… URLs.
const LOCAL_MEDIA_ROOT = "public/uploads";

export class SelfHostedMediaStore implements MediaStore {
  // Image-only media; mirrors the backend MIME allowlist.
  accept = "image/*";
  maxSize = MAX_MEDIA_BYTES;

  constructor(private client: any) {}

  async list(options: MediaListOptions = {}): Promise<MediaList> {
    if (IS_LOCAL) {
      return this.listLocal(options);
    }
    const params = new URLSearchParams();
    if (options.directory && options.directory !== "/") {
      params.set("directory", options.directory);
    }
    const response = await this.fetch(
      `/media?${params}`,
    );
    if (response.status === 401) {
      throw new Error("Unauthorized — please sign in again");
    }
    if (!response.ok) {
      throw new Error(`Media list failed with ${response.status}`);
    }
    const body = await response.json();
    return {
      items: body.items,
      // Single flat page; the media root stays small for a personal site.
      nextOffset: undefined,
    };
  }

  async persist(files: MediaUploadOptions[]): Promise<Media[]> {
    // One request per file; the backend also commits one file per request.
    const results: Media[] = [];
    const errors: unknown[] = [];
    for (const { directory, file } of files) {
      try {
        results.push(await this.uploadOne(directory, file));
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new Error(
        `Upload failed: ${results.length}/${files.length} committed; ` +
          String(errors[0]),
      );
    }
    return results;
  }

  async delete(media: Media): Promise<void> {
    if (IS_LOCAL) {
      // Tina dev server route: DELETE /media/<path-under-repo-root>
      const response = await fetch(
        this.mediaUrl(
          `/${LOCAL_MEDIA_ROOT}/${media.directory ? `${media.directory}/` : ""}${media.filename}`,
        ),
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        throw new Error(`Media delete failed with ${response.status}`);
      }
      return;
    }
    const response = await this.fetch("/media", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        directory: media.directory,
        filename: media.filename,
      }),
    });
    if (!response.ok) {
      throw new Error(`Media delete failed with ${response.status}`);
    }
  }

  parse(media: Media): string {
    // Store the site-relative path in content fields so pages stay portable.
    return `/uploads/${media.filename}`;
  }

  // --- local-mode implementation (Tina dev server /media endpoints) ---

  private async listLocal(
    options: MediaListOptions = {},
  ): Promise<MediaList> {
    const directory = options.directory && options.directory !== "/"
      ? `/${LOCAL_MEDIA_ROOT}/${encodeURIComponent(options.directory)}/`
      : `/${LOCAL_MEDIA_ROOT}/`;
    const params = new URLSearchParams();
    params.set("limit", String(options.limit ?? 20));
    const response = await fetch(
      `${MEDIA_API}/media/list${directory}?${params}`,
    );
    if (response.status === 404) {
      throw new Error("Local media endpoint missing — is `tinacms dev` running?");
    }
    if (!response.ok) {
      throw new Error(`Media list failed with ${response.status}`);
    }
    const body = await response.json();
    const items: Media[] = [];
    for (const dir of body.directories ?? []) {
      items.push({ type: "dir", id: dir, directory: options.directory ?? "", filename: dir });
    }
    for (const file of body.files ?? []) {
      items.push({
        type: "file",
        id: file.filename,
        filename: file.filename,
        directory: options.directory ?? "",
        // Dev server reports paths relative to the repo root
        // (/public/uploads/…) — surface the publicly served URL (/uploads/…).
        src: file.src?.replace(/^\/public\//, "/"),
      });
    }
    return { items, nextOffset: body.cursor || undefined };
  }

  private mediaUrl(urlPath: string): string {
    return `${MEDIA_API}/media${urlPath}`;
  }

  private async uploadLocal(
    directory: string,
    file: File,
  ): Promise<Media> {
    const path = encodeURIComponent(
      `${LOCAL_MEDIA_ROOT}/${directory ? `${directory}/` : ""}${file.name}`,
    );
    const response = await fetch(this.mediaUrl(`/upload/${path}`), {
      method: "POST",
      body: this.uploadFormData(directory, file),
    });
    if (response.status === 404) {
      throw new Error("Local media endpoint missing — is `tinacms dev` running?");
    }
    if (!response.ok) {
      throw new Error(`Upload of ${file.name} failed with ${response.status}`);
    }
    const body = await response.json();
    if (!body?.success) {
      throw new Error(body?.message ?? "Unexpected error uploading media");
    }
    return {
      type: "file",
      id: file.name,
      filename: file.name,
      directory,
      // Local media root uploads (publicFolder: public) → /uploads/<name>.
      src: `/uploads/${directory ? `${directory}/` : ""}${file.name}`,
    };
  }

  private uploadFormData(directory: string, file: File): FormData {
    const formData = new FormData();
    formData.append("file", file, file.name);
    formData.append("directory", directory);
    formData.append("filename", file.name);
    return formData;
  }

  private async uploadOne(
    directory: string,
    file: File,
  ): Promise<Media> {
    if (IS_LOCAL) {
      return this.uploadLocal(directory, file);
    }
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(`${file.name} exceeds the 10 MB upload limit`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dataUrl = `data:${file.type};base64,${bytesToBase64(bytes)}`;
    const response = await this.fetch("/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ directory, filename: file.name, dataUrl }),
    });
    if (response.status === 401) {
      throw new Error("Unauthorized — please sign in again");
    }
    if (response.status === 415) {
      throw new Error(`${file.name}: type ${file.type} is not allowed`);
    }
    if (response.status === 413) {
      throw new Error(`${file.name} exceeds the 10 MB upload limit`);
    }
    if (!response.ok) {
      throw new Error(`Upload of ${file.name} failed with ${response.status}`);
    }
    return response.json();
  }

  // Media requests ride on the same Auth.js token as GraphQL requests.
  private fetch(path: string, init?: RequestInit): Promise<Response> {
    return this.client.authProvider.fetchWithToken(
      `${MEDIA_API}${path}`,
      init,
    );
  }
}
