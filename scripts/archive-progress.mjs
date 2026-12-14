#!/usr/bin/env node
// Keeps PROGRESS.md small: moves the oldest step entries to docs/progress-archive.md.
// The archive is append-only; PROGRESS.md is rebuilt from its header, a pointer, and
// the newest entries. A backup is written before any change, and the result is
// verified line-for-line before the run succeeds.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Thresholds (change here, or pass the matching option).
const MAX_LINES = 300;
const MAX_BYTES = 40 * 1024;
const KEEP_ENTRIES = 3;
const POINTER =
  'Older entries: docs/progress-archive.md (do not read unless asked)';

// One entry per level-2 heading; that is the only stable boundary in this file.
export function splitProgress(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const starts = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^## /.test(lines[i])) starts.push(i);
  }
  if (starts.length === 0) return { eol, header: lines.join(eol), entries: [] };
  const entries = starts.map((start, n) =>
    lines.slice(start, starts[n + 1] ?? lines.length).join(eol),
  );
  return { eol, header: lines.slice(0, starts[0]).join(eol), entries };
}

// Blank lines are layout, not content: compare the lines that carry meaning.
function meaningfulLines(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && line.trim() !== POINTER);
}

function hash(lines) {
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

const tidy = (text) => text.replace(/\s+$/, '');

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

export function archiveProgress(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const progressPath = options.progressPath ?? resolve(cwd, 'PROGRESS.md');
  const archivePath = options.archivePath ?? resolve(cwd, 'docs/progress-archive.md');
  const backupDir = options.backupDir ?? resolve(cwd, 'docs/.progress-backup');
  const maxLines = options.maxLines ?? MAX_LINES;
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const keepEntries = options.keepEntries ?? KEEP_ENTRIES;
  const force = options.force ?? false;
  const dryRun = options.dryRun ?? false;
  // Seam for tests: lets them write a broken file before verification runs.
  const write = options.write ?? writeFileSync;

  const original = readFileSync(progressPath, 'utf8');
  const { eol, header, entries } = splitProgress(original);
  const linesBefore = (original.match(/\n/g) ?? []).length;
  const bytesBefore = Buffer.byteLength(original);
  const base = { linesBefore, bytesBefore, entries: entries.length };

  if (!force && linesBefore <= maxLines && bytesBefore <= maxBytes) {
    return { ...base, status: 'skipped', reason: 'under threshold' };
  }
  if (entries.length <= keepEntries) {
    return { ...base, status: 'skipped', reason: 'too few entries' };
  }

  const moved = entries.slice(0, entries.length - keepEntries);
  const kept = entries.slice(entries.length - keepEntries);
  const movedText = moved.map(tidy).join(eol + eol) + eol;

  // Drop any pointer from a previous run so it is never duplicated.
  const headerLines = header.split(/\r?\n/);
  const firstEntryIndex = headerLines.findIndex((line) => /^## /.test(line));
  const head = firstEntryIndex === -1 ? headerLines : headerLines.slice(0, firstEntryIndex);
  const headerText = head
    .filter((line) => line.trim() !== POINTER)
    .join(eol)
    .replace(/\s+$/, '');
  const newProgress = [
    headerText + eol + eol + POINTER,
    kept.map(tidy).join(eol + eol) + eol,
  ].join(eol + eol);

  const oldArchive = existsSync(archivePath) ? readFileSync(archivePath, 'utf8') : '';
  const archiveHeader = [
    '# Progress archive',
    '',
    'Older PROGRESS.md entries, moved by scripts/archive-progress.mjs. Append-only.',
  ].join(eol);
  const archiveHasHeader = oldArchive.trim() !== '';
  const prefix = archiveHasHeader ? oldArchive : archiveHeader + eol + eol;
  const nextArchive = prefix + (archiveHasHeader ? eol + eol : '') + movedText;

  const summary = {
    ...base,
    status: dryRun ? 'dry-run' : 'archived',
    moved: moved.length,
    kept: kept.length,
    linesAfter: (newProgress.match(/\n/g) ?? []).length,
    archiveLinesAfter: (nextArchive.match(/\n/g) ?? []).length,
  };
  if (dryRun) return summary;

  // Back up both files before touching anything. Never deleted automatically.
  mkdirSync(backupDir, { recursive: true });
  mkdirSync(dirname(archivePath), { recursive: true });
  const stamp = timestamp();
  const backupProgress = resolve(backupDir, `PROGRESS-${stamp}.md`);
  copyFileSync(progressPath, backupProgress);
  const backupArchive = resolve(backupDir, `progress-archive-${stamp}.md`);
  if (existsSync(archivePath)) copyFileSync(archivePath, backupArchive);

  const restore = () => {
    writeFileSync(progressPath, original);
    if (existsSync(backupArchive)) {
      writeFileSync(archivePath, readFileSync(backupArchive));
    } else {
      writeFileSync(archivePath, oldArchive);
    }
  };

  try {
    write(archivePath, nextArchive);
    write(progressPath, newProgress);
  } catch (error) {
    restore();
    throw error;
  }

  // Every original line must appear exactly once, in order, across the two files.
  const archiveAfter = readFileSync(archivePath, 'utf8');
  const progressAfter = readFileSync(progressPath, 'utf8');
  const parts = splitProgress(progressAfter);
  const combined = [
    ...meaningfulLines(headerText),
    ...meaningfulLines(archiveAfter.slice(prefix.length)),
    ...parts.entries.flatMap((entry) => meaningfulLines(entry)),
  ];
  const expected = meaningfulLines(original);
  const preserved =
    archiveAfter.startsWith(oldArchive) &&
    combined.length === expected.length &&
    hash(combined) === hash(expected);

  if (!preserved) {
    restore();
    throw new Error(
      `verification failed: ${combined.length} lines after move, ${expected.length} before; restored backup ${backupProgress}`,
    );
  }

  return { ...summary, backup: backupProgress, verified: true };
}

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run'),
    force: argv.includes('--force'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = archiveProgress(parseArgs(process.argv.slice(2)));
  console.log(
    `PROGRESS.md: ${result.linesBefore} lines, ${result.entries} entries. ` +
      `Moved ${result.moved ?? 0}, kept ${result.kept ?? 0}` +
      (result.reason ? ` (${result.reason})` : '') +
      ` -> ${result.linesAfter ?? result.linesBefore} lines` +
      (result.verified ? ' — verification passed' : ''),
  );
  if (result.backup) console.log(`Backup: ${result.backup}`);
}
