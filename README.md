# Astro + TinaCMS Fullstack Starter

> Edit your site visually in the browser, ship it as fast static HTML —
> and own the whole stack: a **self-hosted Tina backend in Docker** replaces
> TinaCloud, so authentication, visual editing, media and search all run on
> your own server. Frontend deploys free on Cloudflare (or Vercel/Netlify).

```
ddev start          # local dev with visual editing
astro build         # static site + HTTP-architected backend in Docker
```

![Edit the homepage in the TinaCMS admin — the static site updates on save](docs/demo.gif)

Based on the [Tina Astro starter](https://github.com/tinacms/tina-astro-starter) (Apache-2.0); demo content and block components come from that starter.

## Why this exists

Official Tina starters assume [TinaCloud](https://app.tina.io) for the admin.
This starter swaps TinaCloud for a small self-hosted backend container, so
production editing works without a hosted CMS account — useful for personal
sites, blogs and company sites you'd rather not bind to a cloud platform.

## Features

- **Visual editing via `@tinacms/astro`** — a vanilla-JS bridge, no React in the page tree
- **Block builder**: Hero, CTA, Features, Stats, Testimonial, Callout, Content, Split, Video
- **Self-hosted backend** (`backend/`): Express wrapping Tina's official Node
  handler, Auth.js username/password login, **repo-backed media** (uploads
  commit straight into Git via the GitHub API) and a rebuilt-on-boot search index
- **Media works in local dev too** — one custom `MediaStore` serves both modes
  (Tina dev server `/media` endpoints locally, the backend's
  `/api/tina/media` in production). Stock Tina refuses to serve repo media
  from a self-hosted setup whose content API URL is not `localhost`, which the
  port-free DDEV admin URL always is
- **Explicit DDEV routing config** — Traefik + nginx rules (`/admin`, `/graphql`,
  `/searchIndex`, `/media` to Tina; everything else to Astro) with per-project-
  unique router/service names and `Host()` matchers, so several Astro+Tina DDEV
  projects can share one ddev router without stealing each other's routes
- **Git-commits-first**: MongoDB is only a transient index; your Git repo stays the source of truth
- **Host-neutral frontend**: Vercel, Cloudflare and Netlify are auto-detected; anything else falls back to a portable Node server
- **DDEV local dev** with an always-on supervisor daemon, or plain `npm run dev`

## Quickstart (local development, DDEV)

```sh
# Clone the repo
git clone <your-fork-url> && cd astro-tina-starter

# Start DDEV (Tina datalayer :9000/:4001 + Astro :4321 come up automatically)
ddev start

# Open the site and the admin
# Site : http://localhost:4321
# Admin: http://localhost:4321/admin/   ← log in with local auth, no credentials needed
```

Without DDEV, plain Node (≥ 22.22) works too:

```sh
npm install
npm run dev        # tinacms dev + astro dev; admin at http://localhost:4321/admin/
```

## Editing your content

1. Open `/admin/` in your browser.
2. Pick a page or blog post and edit it visually — click-to-focus fields, live preview.
3. Save. In local dev the change is written to `src/content/…` on disk; with the
   self-hosted backend it commits to your GitHub repo, triggering a site rebuild
   on your hosting platform.

Media you upload in the admin saves into `public/uploads/` **in the repo** and
is served from `/uploads/…` after the rebuild — no third-party CDN required.

## Deploying the static site

Every page prerenders to static HTML; the one on-demand route (`/tina-island`,
the visual-editing endpoint) runs on the platform's server runtime.

- **Cloudflare (recommended)**: works out of the box — `wrangler.jsonc` targets
  Workers with `nodejs_compat`. Set `SITE_URL` in
  the Cloudflare environment (Workers exposes no deploy URL), plus
  `TINA_PUBLIC_CONTENT_API_URL` etc. from `.env.example`.
- **Vercel / Netlify**: auto-detected, zero site code changes.
- **Anywhere else**: `npm run build:local` falls back to a portable Node server.

Local/offline builds always work with no cloud checks: `npm run build:local`.

## Deploying the self-hosted backend

The backend is a two-container Docker stack (backend + Mongo) that
bootstraps itself: on first start it clones your content repo, indexes it into
Mongo, builds the admin SPA and starts serving.

```sh
cp backend/.env.example backend/.env    # fill in all values (see file comments)
docker compose -f backend/docker-compose.yml up -d --build
```

What you need:

| Value                          | Purpose                                               |
| ------------------------------ | ----------------------------------------------------- |
| `GITHUB_OWNER` / `GITHUB_REPO` | the content repo the backend clones and commits to    |
| `GITHUB_PERSONAL_ACCESS_TOKEN` | read+contents write on that repo                      |
| `NEXTAUTH_SECRET`              | Auth.js admin session key (`openssl rand -base64 32`) |
| `TINA_PUBLIC_CONTENT_API_URL`  | e.g. `https://cms.example.com/api/tina/gql`           |
| `NEXTAUTH_URL`                 | public HTTPS origin of the admin/backend              |

Put a TLS reverse proxy in front (the compose publishes only
`127.0.0.1:3000` on the host); never expose Mongo.

### Seed the first admin (one-time)

```sh
docker compose -f backend/docker-compose.yml exec tina-backend \
  node_modules/.bin/tsx backend/bootstrap-admin.ts <user> <email> "<password>"
```

All further users are managed in the admin UI (`Users` collection); passwords
are stored only as salted PBKDF2 hashes inside the backend's detached user
store — never in the repo.

### Updating the frontend

Editors save → backend commits → your hosting platform rebuilds the static
site on the branch the backend tracks. Backend container updates: push, then
`docker compose -f backend/docker-compose.yml restart tina-backend` (it re-clones
only when the branch moved).

## Environment variables

See `.env.example` (frontend + backend) and `backend/.env.example`
(deployment-only, next to the compose file). `.env` is gitignored; only
examples with placeholders are committed, and nothing reads secrets from
source.

## Architecture in short

- `src/components/blocks/*` — Tina block types rendered by the Astro pages
- `src/lib/data.ts` — typed loaders wrapping the generated client; the Tina
  collection schema is the single source of truth for types
- `tina/` — schema (`config.ts`, `collections/`), the search/media glue, and
  the `tina/__generated__/` client (regenerated by any Tina build; do not edit)
- `backend/` — the self-hosted admin server (GraphQL + Auth.js + media + search)
- `.ddev/` — the local dev stack (always-on supervisor daemon)
