import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveProgress } from '../scripts/archive-progress.mjs';

const made: string[] = [];
function sandbox(entries: string[], { filler = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'progress-'));
  made.push(dir);
  const body = entries
    .map((name) => `## Step ${name}\n\n${'line\n'.repeat(filler)}**Next:** x\n`)
    .join('\n---\n\n');
  writeFileSync(
    join(dir, 'PROGRESS.md'),
    `# PROGRESS.md — LifeSim build log\n\nIntro.\n\n---\n\n${body}`,
  );
  return dir;
}
afterEach(() => {
  while (made.length) rmSync(made.pop() as string, { recursive: true, force: true });
});

const names = (text: string) =>
  [...text.matchAll(/^## Step (\S+)/gm)].map((m) => m[1]);
const opts = (dir: string, extra = {}) => ({
  cwd: dir,
  maxLines: 10,
  maxBytes: 10_000,
  ...extra,
});

describe('archiveProgress', () => {
  it('moves nothing under the threshold', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4']);
    const before = readFileSync(join(dir, 'PROGRESS.md'), 'utf8');
    const result = archiveProgress(opts(dir, { maxLines: 10_000 }));
    expect(result.status).toBe('skipped');
    expect(readFileSync(join(dir, 'PROGRESS.md'), 'utf8')).toBe(before);
    expect(() => readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8')).toThrow();
  });

  it('moves older entries and keeps the newest three', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4', '1.5']);
    const result = archiveProgress(opts(dir));
    expect(result).toMatchObject({ status: 'archived', moved: 2, kept: 3, verified: true });
    const progress = readFileSync(join(dir, 'PROGRESS.md'), 'utf8');
    const archive = readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8');
    expect(names(progress)).toEqual(['1.3', '1.4', '1.5']);
    expect(names(archive)).toEqual(['1.1', '1.2']);
    expect(progress).toContain('Older entries: docs/progress-archive.md');
    expect(progress.startsWith('# PROGRESS.md — LifeSim build log\n\nIntro.')).toBe(true);
  });

  it('never moves the newest entry', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4']);
    archiveProgress(opts(dir, { keepEntries: 1 }));
    expect(names(readFileSync(join(dir, 'PROGRESS.md'), 'utf8'))).toEqual(['1.4']);
  });

  it('appends to the archive in order across two runs', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4', '1.5']);
    archiveProgress(opts(dir, { keepEntries: 2, force: true }));
    const progressPath = join(dir, 'PROGRESS.md');
    const progress = readFileSync(progressPath, 'utf8');
    writeFileSync(
      progressPath,
      progress +
        '## Step 1.6\n\n**Next:** y\n\n---\n\n## Step 1.7\n\n**Next:** z\n',
    );
    archiveProgress(opts(dir, { keepEntries: 2, force: true }));
    expect(names(readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8'))).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '1.5',
    ]);
    expect(names(readFileSync(progressPath, 'utf8'))).toEqual(['1.6', '1.7']);
  });

  it('is idempotent when nothing is new', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4', '1.5'], { filler: 20 });
    archiveProgress(opts(dir));
    const progress = readFileSync(join(dir, 'PROGRESS.md'), 'utf8');
    const archive = readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8');
    const second = archiveProgress(opts(dir));
    expect(second.status).toBe('skipped');
    expect(second.moved ?? 0).toBe(0);
    expect(readFileSync(join(dir, 'PROGRESS.md'), 'utf8')).toBe(progress);
    expect(readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8')).toBe(archive);
  });

  it('dry-run reports the move and changes nothing', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4']);
    const before = readFileSync(join(dir, 'PROGRESS.md'), 'utf8');
    const result = archiveProgress(opts(dir, { dryRun: true }));
    expect(result).toMatchObject({ status: 'dry-run', moved: 1, kept: 3 });
    expect(result.linesAfter).toBeLessThan(result.linesBefore);
    expect(readFileSync(join(dir, 'PROGRESS.md'), 'utf8')).toBe(before);
    expect(() => readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8')).toThrow();
  });

  it('catches a broken move and restores both files', () => {
    const dir = sandbox(['1.1', '1.2', '1.3', '1.4']);
    const before = readFileSync(join(dir, 'PROGRESS.md'), 'utf8');
    const broken = (path: string, text: string) => {
      writeFileSync(path, path.includes('archive') ? text.replace('**Next:**', 'LOST') : text);
    };
    expect(() => archiveProgress(opts(dir, { write: broken }))).toThrow(/verification failed/);
    expect(readFileSync(join(dir, 'PROGRESS.md'), 'utf8')).toBe(before);
    const archived = readFileSync(join(dir, 'docs/progress-archive.md'), 'utf8');
    expect(archived).not.toContain('LOST');
    expect(existsSync(join(dir, 'docs/.progress-backup'))).toBe(true);
  });
});
