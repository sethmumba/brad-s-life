// The app asks for the access password once per session and keeps it in memory
// only (CLAUDE.md §13). No localStorage, no cookie, nothing written to disk.

let sessionPassword = '';

/** Notified when a password is set, so the sim worker can start using the mind. */
const listeners = new Set<(password: string) => void>();

export function onAppPassword(listener: (password: string) => void): void {
  listeners.add(listener);
  if (sessionPassword) listener(sessionPassword);
}

export function getAppPassword(): string {
  return sessionPassword;
}

export function setAppPassword(value: string): void {
  sessionPassword = value;
  for (const listener of listeners) listener(value);
}

export function hasAppPassword(): boolean {
  return sessionPassword.length > 0;
}

/**
 * Ask once for the password. A rejected password clears it and prompts again on
 * the next call. Returns the password, or null when the user cancels.
 */
export function requestAppPassword(): string | null {
  if (sessionPassword) return sessionPassword;
  const entered = window.prompt('App password (asked once per session)');
  if (!entered) return null;
  const trimmed = entered.trim();
  if (!trimmed) return null;
  setAppPassword(trimmed);
  return trimmed;
}
