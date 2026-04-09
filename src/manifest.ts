/**
 * Deployment Manifest & Status Tracking
 *
 * Project-local .substackdown/manifest.json tracks article state:
 * new → draft → scheduled → published → changed
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';

// --- Types ---

export type ArticleStatus = 'new' | 'draft' | 'scheduled' | 'published' | 'changed';

export interface ArticleEntry {
  postId: string;
  status: ArticleStatus;
  localHash: string;
  remoteHash: string;
  audience: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  lastPushed: string | null;
  lastPulled: string | null;
  dirty: boolean;
}

export interface Manifest {
  version: number;
  publication: string | null;
  articles: Record<string, ArticleEntry>;
}

export interface LogEntry {
  timestamp: string;
  operation: string;
  file: string;
  postId: string | null;
}

// --- Paths ---

const MANIFEST_DIR = '.substackdown';
const MANIFEST_FILE = 'manifest.json';
const LOG_FILE = 'operations.log';

function manifestDir(): string {
  return join(process.cwd(), MANIFEST_DIR);
}

function manifestPath(): string {
  return join(manifestDir(), MANIFEST_FILE);
}

function logPath(): string {
  return join(manifestDir(), LOG_FILE);
}

// --- Hashing ---

export function computeHash(content: string): string {
  return 'sha256:' + createHash('sha256').update(content).digest('hex');
}

// --- Manifest CRUD ---

export function initManifest(publication?: string): Manifest {
  const dir = manifestDir();
  mkdirSync(dir, { recursive: true });

  const manifest: Manifest = {
    version: 1,
    publication: publication || null,
    articles: {},
  };

  writeFileSync(manifestPath(), JSON.stringify(manifest, null, 2));

  // Auto-create .gitignore to exclude sensitive/ephemeral files
  const gitignorePath = join(dir, '.gitignore');
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, [
      '# Exclude sensitive config (contains auth cookies)',
      'config.json',
      'auth.json',
      '',
      '# Exclude operation logs',
      'operations.log',
      '',
    ].join('\n'));
  }

  return manifest;
}

export function loadManifest(): Manifest | null {
  const path = manifestPath();
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf-8'));
}

function saveManifest(manifest: Manifest): void {
  writeFileSync(manifestPath(), JSON.stringify(manifest, null, 2));
}

// --- Article operations ---

export function updateArticleOnPush(
  filePath: string,
  postId: string,
  hash: string,
  frontmatter?: Record<string, string | undefined> | null
): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const now = new Date().toISOString();
  const existing = manifest.articles[filePath];

  manifest.articles[filePath] = {
    postId,
    status: existing?.status === 'published' ? 'changed' : (existing?.status || 'draft'),
    localHash: hash,
    remoteHash: hash,
    audience: frontmatter?.audience || existing?.audience || 'everyone',
    publishedAt: existing?.publishedAt || null,
    scheduledAt: existing?.scheduledAt || null,
    lastPushed: now,
    lastPulled: existing?.lastPulled || null,
    dirty: false,
  };

  saveManifest(manifest);
}

export function updateArticleOnPull(
  filePath: string,
  postId: string,
  hash: string,
  meta: Record<string, unknown>
): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const now = new Date().toISOString();
  const existing = manifest.articles[filePath];

  manifest.articles[filePath] = {
    postId,
    status: meta.is_published ? 'published' : (existing?.status || 'draft'),
    localHash: hash,
    remoteHash: hash,
    audience: (meta.audience as string) || existing?.audience || 'everyone',
    publishedAt: (meta.post_date as string) || existing?.publishedAt || null,
    scheduledAt: existing?.scheduledAt || null,
    lastPushed: existing?.lastPushed || null,
    lastPulled: now,
    dirty: false,
  };

  saveManifest(manifest);
}

export function updateArticleOnPublish(filePath: string, postId: string): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const existing = manifest.articles[filePath];
  if (!existing) return;

  existing.status = 'published';
  existing.publishedAt = new Date().toISOString();
  existing.scheduledAt = null;
  existing.dirty = false;

  saveManifest(manifest);
}

export function updateArticleOnSchedule(filePath: string, postId: string, scheduledAt: string): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const existing = manifest.articles[filePath];
  if (!existing) return;

  existing.status = 'scheduled';
  existing.scheduledAt = scheduledAt;

  saveManifest(manifest);
}

export function updateArticleOnUnschedule(filePath: string, postId: string): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const existing = manifest.articles[filePath];
  if (!existing) return;

  existing.status = 'draft';
  existing.scheduledAt = null;

  saveManifest(manifest);
}

export function markDirty(filePath: string, newHash: string): void {
  const manifest = loadManifest();
  if (!manifest) return;

  const existing = manifest.articles[filePath];
  if (!existing) return;

  existing.localHash = newHash;
  existing.dirty = existing.localHash !== existing.remoteHash;
  if (existing.dirty && existing.status === 'published') {
    existing.status = 'changed';
  }

  saveManifest(manifest);
}

// --- Status queries ---

export function getArticleStatus(filePath: string): ArticleEntry | null {
  const manifest = loadManifest();
  if (!manifest) return null;
  return manifest.articles[filePath] || null;
}

export function getStatusTable(): Array<{
  file: string;
  status: string;
  dirty: boolean;
  postId: string;
  audience: string;
}> {
  const manifest = loadManifest();
  if (!manifest) return [];

  return Object.entries(manifest.articles).map(([file, article]) => ({
    file,
    status: article.status,
    dirty: article.dirty,
    postId: article.postId,
    audience: article.audience,
  }));
}

// --- Operation log ---

export function addLogEntry(operation: string, file: string, postId?: string | null): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    operation,
    file,
    postId: postId || null,
  };
  const path = logPath();
  appendFileSync(path, JSON.stringify(entry) + '\n');
}

export function getLog(): LogEntry[] {
  const path = logPath();
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf-8')
    .trim()
    .split('\n')
    .filter(l => l.length > 0)
    .map(l => JSON.parse(l));
}
