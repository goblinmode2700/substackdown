import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

import {
  computeHash,
  initManifest,
  loadManifest,
  updateArticleOnPush,
  updateArticleOnPull,
  updateArticleOnPublish,
  updateArticleOnSchedule,
  updateArticleOnUnschedule,
  markDirty,
  getArticleStatus,
  getStatusTable,
  addLogEntry,
  getLog,
} from './manifest.js';

// Manifest uses process.cwd() for paths, so we chdir into a temp dir per test
let originalCwd: string;
let tmpDir: string;

function setup() {
  originalCwd = process.cwd();
  tmpDir = mkdtempSync(join(tmpdir(), 'substackdown-test-'));
  process.chdir(tmpDir);
}

function teardown() {
  process.chdir(originalCwd);
  rmSync(tmpDir, { recursive: true, force: true });
}

// --- computeHash ---

describe('computeHash', () => {
  it('returns sha256-prefixed hex string', () => {
    const hash = computeHash('hello world');
    assert.ok(hash.startsWith('sha256:'));
    assert.equal(hash.length, 7 + 64); // "sha256:" + 64 hex chars
  });

  it('is deterministic', () => {
    assert.equal(computeHash('test'), computeHash('test'));
  });

  it('differs for different inputs', () => {
    assert.notEqual(computeHash('a'), computeHash('b'));
  });
});

// --- initManifest / loadManifest ---

describe('initManifest / loadManifest', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('creates .substackdown/ dir and manifest.json', () => {
    initManifest();
    assert.ok(existsSync(join(tmpDir, '.substackdown', 'manifest.json')));
  });

  it('returns manifest with version 1 and empty articles', () => {
    const m = initManifest();
    assert.equal(m.version, 1);
    assert.equal(m.publication, null);
    assert.deepEqual(m.articles, {});
  });

  it('stores publication name when provided', () => {
    const m = initManifest('transpacific');
    assert.equal(m.publication, 'transpacific');
  });

  it('creates .gitignore in .substackdown/', () => {
    initManifest();
    const gitignorePath = join(tmpDir, '.substackdown', '.gitignore');
    assert.ok(existsSync(gitignorePath));
    const content = readFileSync(gitignorePath, 'utf-8');
    assert.ok(content.includes('config.json'));
    assert.ok(content.includes('auth.json'));
    assert.ok(content.includes('operations.log'));
  });

  it('does not overwrite existing .gitignore', () => {
    initManifest();
    const gitignorePath = join(tmpDir, '.substackdown', '.gitignore');
    writeFileSync(gitignorePath, 'custom content');
    initManifest(); // re-init
    const content = readFileSync(gitignorePath, 'utf-8');
    assert.equal(content, 'custom content');
  });

  it('loadManifest returns null when no manifest exists', () => {
    assert.equal(loadManifest(), null);
  });

  it('loadManifest returns the initialized manifest', () => {
    initManifest('mypub');
    const m = loadManifest();
    assert.ok(m);
    assert.equal(m.publication, 'mypub');
    assert.equal(m.version, 1);
  });
});

// --- updateArticleOnPush ---

describe('updateArticleOnPush', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('adds a new article with draft status', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.postId, '123');
    assert.equal(entry.status, 'draft');
    assert.equal(entry.localHash, 'sha256:abc');
    assert.equal(entry.remoteHash, 'sha256:abc');
    assert.equal(entry.dirty, false);
    assert.ok(entry.lastPushed);
  });

  it('preserves draft status on second push', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnPush('post.sub', '123', 'sha256:def');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'draft');
    assert.equal(entry.localHash, 'sha256:def');
  });

  it('transitions published -> changed on push', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnPublish('post.sub', '123');
    updateArticleOnPush('post.sub', '123', 'sha256:def');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'changed');
  });

  it('reads audience from frontmatter', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc', { audience: 'only_paid' });
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.audience, 'only_paid');
  });

  it('does nothing when no manifest exists', () => {
    // Should not throw
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    assert.equal(getArticleStatus('post.sub'), null);
  });
});

// --- updateArticleOnPull ---

describe('updateArticleOnPull', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('adds a new article from pull', () => {
    initManifest();
    updateArticleOnPull('pulled.sub', '456', 'sha256:xyz', { audience: 'everyone' });
    const entry = getArticleStatus('pulled.sub');
    assert.ok(entry);
    assert.equal(entry.postId, '456');
    assert.equal(entry.status, 'draft');
    assert.ok(entry.lastPulled);
  });

  it('sets status to published when is_published is true', () => {
    initManifest();
    updateArticleOnPull('pulled.sub', '456', 'sha256:xyz', {
      is_published: true,
      post_date: '2024-01-15T00:00:00Z',
      audience: 'only_paid',
    });
    const entry = getArticleStatus('pulled.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'published');
    assert.equal(entry.publishedAt, '2024-01-15T00:00:00Z');
    assert.equal(entry.audience, 'only_paid');
  });
});

// --- updateArticleOnPublish ---

describe('updateArticleOnPublish', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('transitions draft -> published', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnPublish('post.sub', '123');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'published');
    assert.ok(entry.publishedAt);
    assert.equal(entry.dirty, false);
  });

  it('clears scheduledAt on publish', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnSchedule('post.sub', '123', '2024-06-01T12:00:00Z');
    updateArticleOnPublish('post.sub', '123');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.scheduledAt, null);
  });

  it('does nothing for unknown article', () => {
    initManifest();
    updateArticleOnPublish('nonexistent.sub', '999');
    assert.equal(getArticleStatus('nonexistent.sub'), null);
  });
});

// --- updateArticleOnSchedule / updateArticleOnUnschedule ---

describe('schedule / unschedule', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('transitions draft -> scheduled with date', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnSchedule('post.sub', '123', '2024-06-01T12:00:00Z');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'scheduled');
    assert.equal(entry.scheduledAt, '2024-06-01T12:00:00Z');
  });

  it('unschedule transitions back to draft and clears date', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnSchedule('post.sub', '123', '2024-06-01T12:00:00Z');
    updateArticleOnUnschedule('post.sub', '123');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'draft');
    assert.equal(entry.scheduledAt, null);
  });
});

// --- markDirty ---

describe('markDirty', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('sets dirty=true when hash changes', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    markDirty('post.sub', 'sha256:different');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.dirty, true);
    assert.equal(entry.localHash, 'sha256:different');
  });

  it('sets dirty=false when hash matches remote', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    markDirty('post.sub', 'sha256:different');
    markDirty('post.sub', 'sha256:abc');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.dirty, false);
  });

  it('transitions published -> changed when dirty', () => {
    initManifest();
    updateArticleOnPush('post.sub', '123', 'sha256:abc');
    updateArticleOnPublish('post.sub', '123');
    markDirty('post.sub', 'sha256:different');
    const entry = getArticleStatus('post.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'changed');
    assert.equal(entry.dirty, true);
  });

  it('does nothing for unknown article', () => {
    initManifest();
    markDirty('nonexistent.sub', 'sha256:abc');
    assert.equal(getArticleStatus('nonexistent.sub'), null);
  });
});

// --- getStatusTable ---

describe('getStatusTable', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('returns empty array when no manifest', () => {
    assert.deepEqual(getStatusTable(), []);
  });

  it('returns empty array when no articles tracked', () => {
    initManifest();
    assert.deepEqual(getStatusTable(), []);
  });

  it('returns all tracked articles', () => {
    initManifest();
    updateArticleOnPush('a.sub', '1', 'sha256:aaa');
    updateArticleOnPush('b.sub', '2', 'sha256:bbb');
    const table = getStatusTable();
    assert.equal(table.length, 2);
    assert.ok(table.some(r => r.file === 'a.sub' && r.postId === '1'));
    assert.ok(table.some(r => r.file === 'b.sub' && r.postId === '2'));
  });
});

// --- addLogEntry / getLog ---

describe('addLogEntry / getLog', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('returns empty log when no manifest dir', () => {
    assert.deepEqual(getLog(), []);
  });

  it('records and retrieves log entries', () => {
    initManifest();
    addLogEntry('push', 'post.sub', '123');
    addLogEntry('pull', 'post.sub', '123');
    const log = getLog();
    assert.equal(log.length, 2);
    assert.equal(log[0].operation, 'push');
    assert.equal(log[0].file, 'post.sub');
    assert.equal(log[0].postId, '123');
    assert.equal(log[1].operation, 'pull');
    assert.ok(log[0].timestamp);
  });

  it('handles null postId', () => {
    initManifest();
    addLogEntry('init', 'project');
    const log = getLog();
    assert.equal(log[0].postId, null);
  });
});

// --- Full state machine: new → draft → scheduled → published → changed ---

describe('full lifecycle state transitions', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('walks through new → draft → scheduled → published → changed', () => {
    initManifest();

    // New article via push → draft
    updateArticleOnPush('lifecycle.sub', '42', 'sha256:v1');
    let entry = getArticleStatus('lifecycle.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'draft');

    // Schedule → scheduled
    updateArticleOnSchedule('lifecycle.sub', '42', '2024-12-25T00:00:00Z');
    entry = getArticleStatus('lifecycle.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'scheduled');

    // Publish → published (clears schedule)
    updateArticleOnPublish('lifecycle.sub', '42');
    entry = getArticleStatus('lifecycle.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'published');
    assert.equal(entry.scheduledAt, null);

    // Local edit → changed
    markDirty('lifecycle.sub', 'sha256:v2');
    entry = getArticleStatus('lifecycle.sub');
    assert.ok(entry);
    assert.equal(entry.status, 'changed');
    assert.equal(entry.dirty, true);

    // Re-push → changed (still changed since it was published)
    updateArticleOnPush('lifecycle.sub', '42', 'sha256:v2');
    entry = getArticleStatus('lifecycle.sub');
    assert.ok(entry);
    // After push with published status, it goes to 'changed'
    assert.equal(entry.dirty, false);
  });
});
