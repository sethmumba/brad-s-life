export interface ArchiveOptions {
  cwd?: string;
  progressPath?: string;
  archivePath?: string;
  backupDir?: string;
  maxLines?: number;
  maxBytes?: number;
  keepEntries?: number;
  force?: boolean;
  dryRun?: boolean;
  write?: (path: string, text: string) => void;
}

export interface ArchiveResult {
  linesBefore: number;
  bytesBefore: number;
  entries: number;
  status: 'skipped' | 'dry-run' | 'archived';
  reason?: string;
  moved?: number;
  kept?: number;
  linesAfter?: number;
  archiveLinesAfter?: number;
  backup?: string;
  verified?: boolean;
}

export function splitProgress(text: string): {
  eol: string;
  header: string;
  entries: string[];
};

export function archiveProgress(options?: ArchiveOptions): ArchiveResult;
