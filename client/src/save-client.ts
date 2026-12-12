// Browser save client (instruction.md step 7.6): keeps the life's save in
// localStorage as the always-available backup, and mirrors it to /api/saves so
// it survives clearing the browser and can be resumed on another device.
//
// A write is local-first: the localStorage copy is updated synchronously and
// always succeeds (unless storage is full), then the server copy is attempted.
// A failed server write leaves the local copy intact, so a life is never lost to
// a network blip. No Three.js, no DOM APIs beyond localStorage/JSON.

import type { SimSave } from '../../sim/save.ts';

export interface SaveClientOptions {
  /** Supplies the app password (memory only). Missing → server write skipped. */
  getPassword: () => string;
  /** Default '/api/saves'. */
  url?: string;
  /** The life this client saves (step 7.6: a new game changes it). */
  getLifeId?: () => string | undefined;
  fetchFn?: typeof fetch;
  /** Storage key for the local backup; one per life. Default `lifesim.save`. */
  getStorageKey?: () => string;
  /** Pluggable storage for tests; defaults to localStorage when present. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface SaveSyncResult {
  /** The local backup was written. */
  local: boolean;
  /** The server copy was written. */
  remote: boolean;
  /** Why the server write was skipped or failed, when it was. */
  reason?: string;
}

/** localStorage may be absent (Node tests, privacy mode); treat it as empty. */
function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export class SaveClient {
  private readonly url: string;
  private readonly getPassword: () => string;
  private readonly getLifeId: () => string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly getStorageKey: () => string;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(options: SaveClientOptions) {
    this.url = options.url ?? '/api/saves';
    this.getPassword = options.getPassword;
    this.getLifeId = options.getLifeId ?? (() => undefined);
    this.fetchFn = options.fetchFn ?? fetch;
    this.getStorageKey = options.getStorageKey ?? (() => 'lifesim.save');
    this.storage = options.storage ?? defaultStorage();
  }

  /** The locally backed-up save, or null when there is none / it is unreadable. */
  local(): SimSave | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.getStorageKey());
      return raw ? (JSON.parse(raw) as SimSave) : null;
    } catch {
      return null;
    }
  }

  /** Write the save locally (synchronously) then to the server. Never throws. */
  async save(save: SimSave): Promise<SaveSyncResult> {
    let local = false;
    if (this.storage) {
      try {
        this.storage.setItem(this.getStorageKey(), JSON.stringify(save));
        local = true;
      } catch {
        // Storage full / blocked: the server copy is the only backup.
      }
    }
    const remote = await this.push(save);
    return remote.reason === undefined ? { local, remote: remote.ok } : { local, remote: remote.ok, reason: remote.reason };
  }

  /** Read the server copy. Returns null when the store is offline or empty. */
  async load(): Promise<SimSave | null> {
    const password = this.getPassword();
    if (!password) return null;
    const params = new URLSearchParams();
    const lifeId = this.getLifeId();
    if (lifeId) params.set('life', lifeId);
    try {
      const response = await this.fetchFn(`${this.url}?${params.toString()}`, {
        headers: { 'x-app-password': password },
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { save?: unknown };
      return body.save && typeof body.save === 'object' ? (body.save as SimSave) : null;
    } catch {
      return null;
    }
  }

  private async push(save: SimSave): Promise<{ ok: boolean; reason?: string }> {
    const password = this.getPassword();
    if (!password) return { ok: false, reason: 'locked' };
    const lifeId = this.getLifeId();
    try {
      const response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-app-password': password },
        body: JSON.stringify({
          ...(lifeId ? { lifeId } : {}),
          save,
        }),
      });
      if (!response.ok) return { ok: false, reason: `http ${response.status}` };
      const body = (await response.json()) as { saved?: unknown; storeOffline?: unknown };
      if (body.storeOffline === true) return { ok: false, reason: 'store offline' };
      return { ok: body.saved !== false };
    } catch {
      return { ok: false, reason: 'network' };
    }
  }
}
