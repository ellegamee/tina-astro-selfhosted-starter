// Self-hosted search endpoint. Tina's admin expects a TinaCloud-style search
// index API under /api/tina/searchIndex (and /api/tina/v2/searchIndex for
// fuzzy queries); we serve it with @tinacms/search's in-memory local index,
// rebuilt from the filesystem at every container start.
import express from 'express';
import { createSchema, FilesystemBridge } from '@tinacms/graphql';
import { LocalSearchIndexClient, SearchIndexer } from '@tinacms/search';
import database from '../tina/database';

// Tina's boot indexing wrote the admin SPA and media under public/; the
// content files live at the container's WORKDIR root.
const ROOT_PATH = '/app';
const STOPWORD_LANGUAGES = ['eng'];

async function buildIndex(): Promise<LocalSearchIndexClient> {
  const rawSchema = await database.getTinaSchema();
  const schema = await createSchema({ schema: rawSchema });
  const bridge = new FilesystemBridge(ROOT_PATH);
  const client = new LocalSearchIndexClient({
    stopwordLanguages: STOPWORD_LANGUAGES,
  });
  await client.onStartIndexing();
  // LocalSearchIndexClient's put() is narrower than the SearchClient type
  // (IndexableDocument[] vs possibly-id-less records) — safe cast: the
  // SearchIndexer always produces documents with _id.
  const indexer = new SearchIndexer({
    client: client as ConstructorParameters<typeof SearchIndexer>[0]["client"],
    bridge,
    schema,
  });
  await indexer.indexAllContent();
  return client;
}

// Installed under /api/tina; asserts ownership of any /searchIndex* URL and
// answers it, otherwise falls through to Tina's catch-all handler.
function searchMiddleware(index: LocalSearchIndexClient) {
  return async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const match = /^\/(?:(v2)\/)?searchIndex/.exec(req.url);
    if (!match) {
      next();
      return;
    }
    const fuzzy = Boolean(match[1]);
    try {
      switch (req.method) {
        case 'GET':
          await handleQuery(index, fuzzy, req, res);
          return;
        case 'POST':
          // Index writes are handled server-side at startup; accept the admin's
          // indexing calls but ignore them.
          res.json({ success: true });
          return;
        case 'DELETE':
          // Same: index is rebuilt from git on every container restart.
          res.json({ success: true });
          return;
        default:
          res.statusCode = 405;
          res.end();
          return;
      }
    } catch (err) {
      console.error('[tina-backend] search error', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.json({ error: 'search failed' });
      }
    }
  };
}

async function handleQuery(
  index: LocalSearchIndexClient,
  fuzzy: boolean,
  req: express.Request,
  res: express.Response,
) {
  const limit = Number(req.query.limit) || 15;
  const cursor =
    typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  if (fuzzy) {
    const query = String(req.query.query ?? '');
    const response = await index.query(query, {
      fuzzy: true,
      limit,
      cursor,
    });
    res.json(response);
    return;
  }
  // Legacy contract from the admin: ?q={"AND":["term1","term2",...]}
  const parsed = JSON.parse(String(req.query.q ?? '{}'));
  const terms: string[] = parsed.AND ?? [];
  const collection = terms
    .filter((term) => term.startsWith('_collection:'))
    .map((term) => term.slice('_collection:'.length))[0];
  const scoredTerms = terms.filter((term) => !term.startsWith('_collection:'));
  const response = await index.query(scoredTerms.join(' '), { limit, cursor });
  const results = collection
    ? response.results.filter((r) => r._id.startsWith(`${collection}:`))
    : response.results;
  res.json({ ...response, results });
}

export async function initSearch(): Promise<express.RequestHandler> {
  return searchMiddleware(await buildIndex());
}
