// Browser relationship client (instruction.md step 8.3): mirrors the life's
// relationship scores to /api/relationships and reads them back after a reload.
// A failed write leaves the in-memory book untouched, so the game keeps playing
// and the next change retries. No Three.js, no DOM.

import type { Relationship } from '../../sim/relationships.ts';

export interface RelationshipClientOptions {
  /** Where to POST/GET. Default '/api/relationships'. */
  url?: string;
  /** Supplies the app password (memory only). Missing → locked, no writes. */
  getPassword: () => string;
  /** The life these scores belong to. */
  getLifeId?: () => string | undefined;
  fetchFn?: typeof fetch;
}

export class RelationshipClient {
  private readonly url: string;
  private readonly getPassword: () => string;
  private readonly getLifeId: () => string | undefined;
  private readonly fetchFn: typeof fetch;

  constructor(options: RelationshipClientOptions) {
    this.url = options.url ?? '/api/relationships';
    this.getPassword = options.getPassword;
    this.getLifeId = options.getLifeId ?? (() => undefined);
    this.fetchFn = options.fetchFn ?? fetch;
  }

  /** Write changed relationships. Never throws; false means try again later. */
  async push(rows: readonly Relationship[]): Promise<boolean> {
    if (rows.length === 0) return true;
    const password = this.getPassword();
    if (!password) return false;
    const lifeId = this.getLifeId();
    try {
      const response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-app-password': password },
        body: JSON.stringify({
          ...(lifeId ? { lifeId } : {}),
          relationships: rows,
        }),
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { saved?: unknown; storeOffline?: unknown };
      return body.storeOffline !== true && body.saved !== 0;
    } catch {
      return false;
    }
  }

  /** The server copy, or [] when locked, offline or empty. Never throws. */
  async load(): Promise<Relationship[]> {
    const password = this.getPassword();
    if (!password) return [];
    const params = new URLSearchParams();
    const lifeId = this.getLifeId();
    if (lifeId) params.set('life', lifeId);
    try {
      const response = await this.fetchFn(`${this.url}?${params.toString()}`, {
        headers: { 'x-app-password': password },
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { rows?: unknown };
      return Array.isArray(body.rows) ? (body.rows as Relationship[]) : [];
    } catch {
      return [];
    }
  }
}
