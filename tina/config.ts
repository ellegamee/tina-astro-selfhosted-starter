import { defineConfig, LocalAuthProvider } from 'tinacms';
import { BlogCollection } from './collections/blog';
import { GlobalConfigCollection } from './collections/global-config';
import { PageCollection } from './collections/page';
import { TinaUserCollection, UsernamePasswordAuthJSProvider } from 'tinacms-authjs/dist/tinacms';
import { SelfHostedSearchClient } from './search-client';
import { SelfHostedMediaStore } from './media-store';

// Defaults to local (LocalAuthProvider, stock media store); the self-hosted
// container forces TINA_PUBLIC_IS_LOCAL=false (Auth.js login, repo media).
const isLocal = process.env.TINA_PUBLIC_IS_LOCAL !== 'false';

// Extra browser origins the admin may be used from (frontend domain etc.).
// Comma-separated: TINA_PUBLIC_ALLOWED_ORIGINS=https://example.com,https://www.example.com
const allowedOrigins = (process.env.TINA_PUBLIC_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export default defineConfig({
  // GraphQL endpoint of the self-hosted backend. Must be TINA_PUBLIC_* so it
  // gets embedded in the admin build (see config reference on env scoping).
  // Set once per deployment, e.g. https://cms.example.com/api/tina/gql
  contentApiUrlOverride:
    process.env.TINA_PUBLIC_CONTENT_API_URL ?? 'http://localhost:4001/graphql',

  authProvider: isLocal
    ? new LocalAuthProvider()
    : new UsernamePasswordAuthJSProvider(),

  // Bind 0.0.0.0 so Docker port publishing can reach the admin.
  build: {
    host: true,
    outputFolder: 'admin',
    publicFolder: 'public',
  },
  server: {
    allowedOrigins: [
      ...allowedOrigins,
      'http://localhost:4321',
      'http://localhost:5173',
      'http://localhost:3000',
    ],
  },
  // Self-hosted search: the admin needs `search.enabled` to show the search
  // inputs; the custom searchClient routes queries to the backend's
  // /api/tina/searchIndex (search is TinaCloud-only in stock Tina).
  search: {
    stopwordLanguages: ['eng'],
    searchClient: new SelfHostedSearchClient(),
  },
  // Repo-based media plus self-hosting: the stock `tina` store needs
  // TinaCloud, so production uploads go through the backend's /api/tina/media
  // endpoint (commits to git via GitHub). The custom store also handles local
  // dev — pointing at the Tina dev server's own /media endpoints — because the
  // stock store refuses to run when the content API URL is not localhost
  // (Tina's "Repo-based media isn't available when self-hosting" error), which
  // is exactly the case with the port-free ddev.site admin URL.
  // NOTE: only `loadCustomStore` — Tina's admin setupMedia prefers a
  // `media.tina` block when present, which would use the stock store and
  // trigger the self-hosted media error. The dev server's /media endpoints
  // are then rooted at the repo root, so media-store.ts prefixes local
  // media paths with `public/uploads` itself. `mediaRoot: 'uploads'` is also
  // the dev server's default, so dropping the tina block is safe.
  media: {
    loadCustomStore: async () => SelfHostedMediaStore,
  },
  schema: {
    collections: [
      // Auth collection: users are managed via the admin UI; the file only
      // ever contains salted PBKDF2 hashes (hashing is server-side).
      TinaUserCollection,
      BlogCollection,
      PageCollection,
      GlobalConfigCollection,
    ],
  },
});
