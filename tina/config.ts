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
  // TinaCloud, so in production the custom store routes uploads through the
  // backend's /api/tina/media endpoint (commits to git via GitHub). Local
  // dev keeps the stock store, served by the local Tina dev server.
  // Note: loadCustomStore expects the store class itself (Tina constructs it
  // with the Tina client so authProvider token calls work).
  media: isLocal
    ? {
        tina: {
          mediaRoot: 'uploads',
          publicFolder: 'public',
        },
      }
    : {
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
