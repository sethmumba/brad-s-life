// The app asks for the access password through a modal and keeps it in memory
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
 * Open the password modal. Resolves with the password, or null when the user
 * cancels. Reopening after a reject just asks again; nothing is persisted.
 */
export function openPasswordModal(message?: string): Promise<string | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'hud-modal-backdrop';

    const modal = document.createElement('form');
    modal.className = 'hud-modal';
    modal.innerHTML = '';

    const heading = document.createElement('div');
    heading.textContent = message ?? 'App password';
    heading.style.fontWeight = '600';

    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'current-password';
    input.placeholder = 'password';

    const actions = document.createElement('div');
    actions.className = 'hud-modal-actions';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'hud-button';
    cancel.textContent = 'Cancel';

    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'hud-button';
    submit.textContent = 'Unlock';

    actions.append(cancel, submit);
    modal.append(heading, input, actions);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    input.focus();

    function close(value: string | null): void {
      backdrop.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') close(null);
    }
    cancel.addEventListener('click', () => close(null));
    modal.addEventListener('submit', (event) => {
      event.preventDefault();
      const trimmed = input.value.trim();
      if (!trimmed) return;
      setAppPassword(trimmed);
      close(trimmed);
    });
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) close(null);
    });
    document.addEventListener('keydown', onKey, true);
  });
}
