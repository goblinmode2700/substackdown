import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// We test sync functions that rely on:
// 1. Config files in ~/.substackdown/ — we override HOME to isolate
// 2. global fetch — we mock it
// 3. Parser/emitter/decompiler — real implementations (integration-level)

import {
  loadAuth,
  addPublication,
  listPublications,
  setDefaultPublication,
  pull,
  push,
  listDrafts,
  publish,
  schedule,
  unschedule,
  getSections,
  checkOnline,
} from './sync.js';

// --- Helpers ---

let originalHome: string | undefined;
let originalSid: string | undefined;
let originalUrl: string | undefined;
let tmpHome: string;
let fetchMock: ReturnType<typeof mock.fn>;

function getFetchCall(index: number): [string, RequestInit & { headers: Headers }] {
  const call = fetchMock.mock.calls[index];
  return call.arguments as unknown as [string, RequestInit & { headers: Headers }];
}

function setupHome() {
  originalHome = process.env.HOME;
  originalSid = process.env.SUBSTACK_SID;
  originalUrl = process.env.SUBSTACK_URL;
  tmpHome = mkdtempSync(join(tmpdir(), 'substackdown-sync-test-'));
  process.env.HOME = tmpHome;
  // Clear env vars so config file is used
  delete process.env.SUBSTACK_SID;
  delete process.env.SUBSTACK_URL;
}

function teardownHome() {
  process.env.HOME = originalHome;
  if (originalSid !== undefined) process.env.SUBSTACK_SID = originalSid;
  else delete process.env.SUBSTACK_SID;
  if (originalUrl !== undefined) process.env.SUBSTACK_URL = originalUrl;
  else delete process.env.SUBSTACK_URL;
  rmSync(tmpHome, { recursive: true, force: true });
}

function mockFetch(status: number, body: unknown) {
  fetchMock = mock.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  }));
  (globalThis as any).fetch = fetchMock;
}

function mockFetchSequence(responses: Array<{ status: number; body: unknown }>) {
  let callIndex = 0;
  fetchMock = mock.fn(async () => {
    const resp = responses[callIndex] || responses[responses.length - 1];
    callIndex++;
    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      text: async () => JSON.stringify(resp.body),
      json: async () => resp.body,
    };
  });
  (globalThis as any).fetch = fetchMock;
}

let originalFetch: typeof globalThis.fetch;

function saveFetch() {
  originalFetch = globalThis.fetch;
}

function restoreFetch() {
  globalThis.fetch = originalFetch;
}

// --- loadAuth ---

describe('loadAuth', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('loads from env vars when both set', () => {
    process.env.SUBSTACK_SID = 'test-sid';
    process.env.SUBSTACK_URL = 'https://test.substack.com';
    const auth = loadAuth();
    assert.equal(auth.sid, 'test-sid');
    assert.equal(auth.baseUrl, 'https://test.substack.com');
  });

  it('throws when no config and no env vars', () => {
    assert.throws(() => loadAuth(), /No auth configured/);
  });

  it('loads from config file', () => {
    addPublication('https://mypub.substack.com', 'my-sid', 'mypub');
    const auth = loadAuth('mypub');
    assert.equal(auth.sid, 'my-sid');
    assert.equal(auth.baseUrl, 'https://mypub.substack.com');
  });

  it('loads default publication when no name specified', () => {
    addPublication('https://first.substack.com', 'sid-1', 'first');
    addPublication('https://second.substack.com', 'sid-2', 'second');
    const auth = loadAuth();
    assert.equal(auth.sid, 'sid-1'); // first added becomes default
  });

  it('falls back to first publication if default not found', () => {
    // Write a config with no default
    const configDir = join(tmpHome, '.substackdown');
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      publications: {
        fallback: { url: 'https://fallback.substack.com', sid: 'fb-sid' },
      },
    }));
    const auth = loadAuth();
    assert.equal(auth.sid, 'fb-sid');
  });
});

// --- addPublication / listPublications / setDefaultPublication ---

describe('publication management', () => {
  beforeEach(setupHome);
  afterEach(teardownHome);

  it('addPublication creates config and returns name', () => {
    const name = addPublication('https://cool.substack.com', 'sid-123');
    assert.equal(name, 'cool');
    const configPath = join(tmpHome, '.substackdown', 'config.json');
    assert.ok(existsSync(configPath));
  });

  it('addPublication uses custom name if provided', () => {
    const name = addPublication('https://example.substack.com', 'sid', 'myname');
    assert.equal(name, 'myname');
  });

  it('addPublication strips trailing slash from URL', () => {
    addPublication('https://test.substack.com/', 'sid', 'test');
    const auth = loadAuth('test');
    assert.equal(auth.baseUrl, 'https://test.substack.com');
  });

  it('listPublications returns all configured pubs', () => {
    addPublication('https://a.substack.com', 'sid-a', 'a');
    addPublication('https://b.substack.com', 'sid-b', 'b');
    const pubs = listPublications();
    assert.equal(pubs.length, 2);
    assert.ok(pubs.some(p => p.name === 'a' && p.isDefault));
    assert.ok(pubs.some(p => p.name === 'b' && !p.isDefault));
  });

  it('setDefaultPublication changes the default', () => {
    addPublication('https://a.substack.com', 'sid-a', 'a');
    addPublication('https://b.substack.com', 'sid-b', 'b');
    setDefaultPublication('b');
    const auth = loadAuth();
    assert.equal(auth.sid, 'sid-b');
  });

  it('setDefaultPublication throws for unknown pub', () => {
    addPublication('https://a.substack.com', 'sid-a', 'a');
    assert.throws(() => setDefaultPublication('nonexistent'), /not found/);
  });

  it('auto-migrates legacy auth.json', () => {
    const configDir = join(tmpHome, '.substackdown');
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'auth.json'), JSON.stringify({
      sid: 'legacy-sid',
      baseUrl: 'https://legacy.substack.com',
    }));
    const auth = loadAuth();
    assert.equal(auth.sid, 'legacy-sid');
    assert.equal(auth.baseUrl, 'https://legacy.substack.com');
    // Config.json should now exist after migration
    assert.ok(existsSync(join(configDir, 'config.json')));
  });
});

// --- pull ---

describe('pull', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('fetches draft and converts to .sub', async () => {
    const pmBody = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] },
      ],
    });

    mockFetch(200, {
      id: 123,
      draft_title: 'Test Post',
      draft_body: pmBody,
      slug: 'test-post',
      audience: 'everyone',
    });

    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const result = await pull('123', auth);
    assert.ok(result.sub.includes('Hello world'));
    assert.ok(result.sub.includes('title: Test Post'));
    assert.equal(result.meta.draft_title, 'Test Post');
  });

  it('throws on empty body', async () => {
    mockFetch(200, { id: 123, draft_title: 'Empty' });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => pull('123', auth), /No body content/);
  });

  it('throws on API error', async () => {
    mockFetch(401, { error: 'Unauthorized' });
    const auth = { sid: 'bad', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => pull('123', auth, { maxRetries: 0 }), /401/);
  });

  it('throws on 404', async () => {
    mockFetch(404, 'Not found');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => pull('999', auth, { maxRetries: 0 }), /404/);
  });

  it('throws on 500 after retries exhausted', async () => {
    mockFetch(500, 'Internal error');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => pull('123', auth, { maxRetries: 0 }), /500/);
  });
});

// --- push ---

describe('push', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('creates new draft when no post_id', async () => {
    mockFetch(200, { id: 456 });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const result = await push('Hello world\n', auth);
    assert.equal(result.postId, '456');
    assert.ok(result.url.includes('/publish/post/456'));

    // Verify fetch was called with POST
    assert.equal(fetchMock.mock.calls.length, 1);
    const [url, opts] = getFetchCall(0);
    assert.ok(url.endsWith('/api/v1/drafts'));
    assert.equal(opts.method, 'POST');
  });

  it('updates existing draft when post_id in frontmatter', async () => {
    mockFetch(200, { id: 789 });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const sub = `---
title: My Post
post_id: 789
---
Content here
`;
    const result = await push(sub, auth);
    assert.equal(result.postId, '789');

    // Verify fetch was called with PUT to the specific draft
    const [url, opts] = getFetchCall(0);
    assert.ok(url.includes('/api/v1/drafts/789'));
    assert.equal(opts.method, 'PUT');
  });

  it('includes title and subtitle in payload', async () => {
    mockFetch(200, { id: 100 });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const sub = `---
title: My Title
subtitle: My Subtitle
audience: only_paid
---
Content
`;
    await push(sub, auth);
    const [, opts] = getFetchCall(0);
    const payload = JSON.parse(opts.body as string);
    assert.equal(payload.draft_title, 'My Title');
    assert.equal(payload.draft_subtitle, 'My Subtitle');
    assert.equal(payload.audience, 'only_paid');
  });

  it('throws on API error', async () => {
    mockFetch(401, { error: 'Unauthorized' });
    const auth = { sid: 'bad', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => push('Hello\n', auth, { maxRetries: 0 }), /401/);
  });
});

// --- listDrafts ---

describe('listDrafts', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('returns parsed draft list', async () => {
    mockFetch(200, [
      { id: 1, draft_title: 'Draft One', draft_updated_at: '2024-01-15T00:00:00Z' },
      { id: 2, title: 'Draft Two', updated_at: '2024-01-16T00:00:00Z' },
    ]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const drafts = await listDrafts(auth);
    assert.equal(drafts.length, 2);
    assert.equal(drafts[0].id, '1');
    assert.equal(drafts[0].title, 'Draft One');
    assert.equal(drafts[1].title, 'Draft Two');
  });

  it('handles untitled drafts', async () => {
    mockFetch(200, [{ id: 1 }]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const drafts = await listDrafts(auth);
    assert.equal(drafts[0].title, '(untitled)');
  });

  it('returns empty array for empty response', async () => {
    mockFetch(200, []);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const drafts = await listDrafts(auth);
    assert.equal(drafts.length, 0);
  });
});

// --- publish ---

describe('publish', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('calls prepublish then publish endpoint', async () => {
    mockFetchSequence([
      { status: 200, body: { ok: true } },         // prepublish
      { status: 200, body: { id: 123, published: true } }, // publish
    ]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const result = await publish('123', { send: true }, auth);
    assert.equal((result as any).published, true);

    // Verify two calls: prepublish + publish
    assert.equal(fetchMock.mock.calls.length, 2);
    const [url1] = getFetchCall(0);
    const [url2, opts2] = getFetchCall(1);
    assert.ok(url1.includes('/prepublish'));
    assert.ok(url2.includes('/publish'));
    assert.equal(opts2.method, 'POST');
  });

  it('throws when prepublish fails', async () => {
    mockFetch(400, { error: 'Validation failed' });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => publish('123', {}, auth), /400/);
  });
});

// --- schedule ---

describe('schedule', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('sends schedule request with date', async () => {
    mockFetch(200, { scheduled: true });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await schedule('123', '2024-06-01T12:00:00Z', auth);

    const [url, opts] = getFetchCall(0);
    assert.ok(url.includes('/schedule'));
    assert.equal(opts.method, 'POST');
    const payload = JSON.parse(opts.body as string);
    assert.equal(payload.post_date, '2024-06-01T12:00:00Z');
  });
});

// --- unschedule ---

describe('unschedule', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('sends unschedule request', async () => {
    mockFetch(200, { ok: true });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await unschedule('123', auth);

    const [url, opts] = getFetchCall(0);
    assert.ok(url.includes('/unschedule'));
    assert.equal(opts.method, 'POST');
  });
});

// --- getSections ---

describe('getSections', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('returns parsed sections', async () => {
    mockFetch(200, [
      { id: 1, name: 'Dispatches' },
      { id: 2, name: 'Deep Dives' },
    ]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const sections = await getSections(auth);
    assert.equal(sections.length, 2);
    assert.equal(sections[0].id, '1');
    assert.equal(sections[0].name, 'Dispatches');
  });
});

// --- fetchWithAuth header verification ---

describe('fetchWithAuth headers', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('sends Cookie and Content-Type headers', async () => {
    mockFetch(200, []);
    const auth = { sid: 'my-secret-sid', baseUrl: 'https://test.substack.com' };
    await listDrafts(auth);

    const [, opts] = getFetchCall(0);
    const headers = opts.headers;
    assert.ok(headers instanceof Headers);
    assert.equal(headers.get('Cookie'), 'substack.sid=my-secret-sid');
    assert.equal(headers.get('Content-Type'), 'application/json');
  });
});

// --- Retry logic ---

describe('retry logic', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('retries on 429 and eventually succeeds', async () => {
    mockFetchSequence([
      { status: 429, body: 'Rate limited' },
      { status: 200, body: [] },
    ]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const drafts = await listDrafts(auth, { maxRetries: 1 });
    assert.equal(drafts.length, 0);
    assert.equal(fetchMock.mock.calls.length, 2);
  });

  it('retries on 500 and eventually succeeds', async () => {
    mockFetchSequence([
      { status: 500, body: 'Server error' },
      { status: 200, body: [] },
    ]);
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    const drafts = await listDrafts(auth, { maxRetries: 1 });
    assert.equal(drafts.length, 0);
    assert.equal(fetchMock.mock.calls.length, 2);
  });

  it('does not retry on 401', async () => {
    mockFetch(401, 'Unauthorized');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => listDrafts(auth, { maxRetries: 3 }), /401/);
    assert.equal(fetchMock.mock.calls.length, 1);
  });

  it('does not retry on 404', async () => {
    mockFetch(404, 'Not found');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => listDrafts(auth, { maxRetries: 3 }), /404/);
    assert.equal(fetchMock.mock.calls.length, 1);
  });

  it('throws after all retries exhausted on 500', async () => {
    mockFetch(500, 'Server error');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => listDrafts(auth, { maxRetries: 2 }), /500/);
    assert.equal(fetchMock.mock.calls.length, 3); // initial + 2 retries
  });

  it('skips retries when maxRetries is 0', async () => {
    mockFetch(500, 'Server error');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    await assert.rejects(() => listDrafts(auth, { maxRetries: 0 }), /500/);
    assert.equal(fetchMock.mock.calls.length, 1);
  });
});

// --- Structured error messages ---

describe('structured error messages', () => {
  beforeEach(() => { setupHome(); saveFetch(); });
  afterEach(() => { teardownHome(); restoreFetch(); });

  it('includes status code, method, and URL in error', async () => {
    mockFetch(403, 'Forbidden');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    try {
      await listDrafts(auth, { maxRetries: 0 });
      assert.fail('Should have thrown');
    } catch (err: any) {
      assert.ok(err.message.includes('403'));
      assert.ok(err.message.includes('GET'));
      assert.ok(err.message.includes('test.substack.com'));
    }
  });

  it('includes HTTP method in error for POST', async () => {
    mockFetch(422, 'Unprocessable');
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    try {
      await push('Hello\n', auth, { maxRetries: 0 });
      assert.fail('Should have thrown');
    } catch (err: any) {
      assert.ok(err.message.includes('POST'));
    }
  });

  it('includes response body in error', async () => {
    mockFetch(400, { error: 'Invalid field', detail: 'title too long' });
    const auth = { sid: 'test', baseUrl: 'https://test.substack.com' };
    try {
      await listDrafts(auth, { maxRetries: 0 });
      assert.fail('Should have thrown');
    } catch (err: any) {
      assert.ok(err.message.includes('Invalid field'));
    }
  });
});

// --- Offline detection ---

describe('checkOnline', () => {
  it('returns true for resolvable hostname', async () => {
    // localhost should always resolve
    const online = await checkOnline('localhost');
    assert.equal(online, true);
  });

  it('returns false for unresolvable hostname', async () => {
    const online = await checkOnline('this-host-does-not-exist-xyz123.invalid');
    assert.equal(online, false);
  });
});
