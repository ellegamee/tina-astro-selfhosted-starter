// Fallback search client for self-hosted Tina (search is officially
// TinaCloud-only upstream). When `schema.config.search.searchClient` is set in
// tina/config.ts, the admin uses this instead of TinaCloud's
// TinaCMSSearchClient. It mirrors that client's URL conventions so
// backend/search.ts can serve both shapes with the same parsing code.
const CONTENT_API_URL = process.env.TINA_PUBLIC_CONTENT_API_URL ?? 'http://localhost:4001/graphql';
const SEARCH_BASE = CONTENT_API_URL.replace(/\/?graphql\/?$/, '');

export class SelfHostedSearchClient {
  private baseUrl(fuzzy: boolean): string {
    return `${SEARCH_BASE}/${fuzzy ? 'v2/' : ''}searchIndex/self-hosted/main`;
  }

  async query(
    term: string,
    options: {
      limit?: number;
      cursor?: string;
      collection?: string;
      fuzzy?: boolean;
    } = {}
  ) {
    const fuzzy = options.fuzzy ?? false;
    const params = new URLSearchParams();
    if (fuzzy) {
      params.set('query', term);
    } else {
      // Legacy contract: an AND-list of terms; the backend filters results on
      // a leading `_collection:<name>` term.
      const terms = term.trim().split(/\s+/);
      if (options.collection) terms.push(`_collection:${options.collection}`);
      params.set('q', JSON.stringify({ AND: terms }));
    }
    if (options.limit) params.set('limit', String(options.limit));
    if (options.cursor) params.set('cursor', options.cursor);
    const response = await fetch(`${this.baseUrl(fuzzy)}?${params}`);
    if (!response.ok) {
      throw new Error(`Search request failed: ${response.status}`);
    }
    return response.json();
  }

  // The backend builds its index in-memory at container start, so the admin
  // never writes to it.
  // biome-ignore lint/suspicious/noEmptyBlockStatements: backend index is in-memory; no-op by design
  async put(): Promise<void> {}

  // biome-ignore lint/suspicious/noEmptyBlockStatements: backend index is in-memory; no-op by design
  async del(): Promise<void> {}

  supportsClientSideIndexing(): boolean {
    return false;
  }
  getDefaultLimit(): number {
    return 15;
  }
}
