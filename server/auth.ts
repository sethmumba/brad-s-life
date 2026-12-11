// Constant-time password check for every /api route (CLAUDE.md §13). Hashing
// both sides first gives equal-length buffers, so timingSafeEqual cannot throw
// and the comparison leaks no length information either.

import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

export function passwordMatches(
  expected: string | undefined,
  provided: string | null | undefined,
): boolean {
  const header = provided?.trim();
  if (!expected || !header) return false;
  return timingSafeEqual(digest(expected), digest(header));
}
