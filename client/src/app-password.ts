// The app asks for the access password once per session and keeps it in memory
// only (CLAUDE.md §13). No localStorage, no cookie, nothing written to disk.

let sessionPassword = '';

export function getAppPassword(): string {
  return sessionPassword;
}

export function setAppPassword(value: string): void {
  sessionPassword = value;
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
  sessionPassword = entered.trim();
  return sessionPassword || null;
}
