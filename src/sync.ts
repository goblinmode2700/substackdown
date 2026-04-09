/**
 * Substack Sync — push/pull/publish drafts via the internal API
 *
 * Authentication: uses the `substack.sid` cookie from your browser session.
 * Multi-publication config stored in ~/.substackdown/config.json.
 * Legacy single-pub auth.json is auto-migrated.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import dns from 'dns/promises';
import { parse } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';

function configDir(): string { return join(homedir(), '.substackdown'); }
function configFile(): string { return join(configDir(), 'config.json'); }
function legacyAuthFile(): string { return join(configDir(), 'auth.json'); }

// --- Auth types ---

export interface AuthConfig {
  sid: string;
  baseUrl: string; // e.g. https://transpacific.substack.com
}

export interface PublicationConfig {
  url: string;
  sid: string;
}

export interface MultiPubConfig {
  publications: Record<string, PublicationConfig>;
  default?: string;
}

// --- Config management ---

function ensureConfigDir(): void {
  mkdirSync(configDir(), { recursive: true });
}

function loadConfig(): MultiPubConfig {
  if (existsSync(configFile())) {
    return JSON.parse(readFileSync(configFile(), 'utf-8'));
  }

  // Auto-migrate legacy auth.json
  if (existsSync(legacyAuthFile())) {
    const legacy = JSON.parse(readFileSync(legacyAuthFile(), 'utf-8')) as { sid: string; baseUrl: string };
    const name = extractPubName(legacy.baseUrl);
    const config: MultiPubConfig = {
      publications: {
        [name]: { url: legacy.baseUrl, sid: legacy.sid },
      },
      default: name,
    };
    saveConfig(config);
    return config;
  }

  return { publications: {} };
}

function saveConfig(config: MultiPubConfig): void {
  ensureConfigDir();
  writeFileSync(configFile(), JSON.stringify(config, null, 2));
}

function extractPubName(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    return hostname.split('.')[0]; // e.g. "transpacific" from "transpacific.substack.com"
  } catch {
    return url;
  }
}

export function addPublication(url: string, sid: string, name?: string): string {
  const config = loadConfig();
  const pubName = name || extractPubName(url);
  config.publications[pubName] = { url: url.replace(/\/$/, ''), sid };
  if (!config.default) config.default = pubName;
  saveConfig(config);
  return pubName;
}

export function listPublications(): Array<{ name: string; url: string; isDefault: boolean }> {
  const config = loadConfig();
  return Object.entries(config.publications).map(([name, pub]) => ({
    name,
    url: pub.url,
    isDefault: config.default === name,
  }));
}

export function setDefaultPublication(name: string): void {
  const config = loadConfig();
  if (!config.publications[name]) {
    throw new Error(`Publication "${name}" not found. Run "substackdown auth list" to see available publications.`);
  }
  config.default = name;
  saveConfig(config);
}

export function loadAuth(pubName?: string): AuthConfig {
  // 1. Check env vars (highest priority)
  const sid = process.env.SUBSTACK_SID;
  const baseUrl = process.env.SUBSTACK_URL;
  if (sid && baseUrl) {
    return { sid, baseUrl };
  }

  // 2. Load from multi-pub config
  const config = loadConfig();
  const name = pubName || config.default;

  if (!name || !config.publications[name]) {
    if (Object.keys(config.publications).length === 0) {
      throw new Error(
        `No auth configured. Run: substackdown auth add <publication-url> <sid>\n` +
        `Or set SUBSTACK_SID and SUBSTACK_URL env vars.\n` +
        `To get your SID: open Substack in Chrome -> DevTools -> Application -> Cookies -> copy "substack.sid" value`
      );
    }
    // Fall back to first available publication
    const firstName = Object.keys(config.publications)[0];
    const pub = config.publications[firstName];
    return { sid: pub.sid, baseUrl: pub.url };
  }

  const pub = config.publications[name];
  return { sid: pub.sid, baseUrl: pub.url };
}

/** @deprecated Use addPublication() instead */
export function saveAuth(config: AuthConfig): void {
  addPublication(config.baseUrl, config.sid);
}

// --- HTTP helpers ---

export interface FetchOptions {
  maxRetries?: number;
  verbose?: boolean;
}

const DEFAULT_MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000]; // exponential backoff: 1s, 2s, 4s

function isRetryable(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

export async function checkOnline(hostname?: string): Promise<boolean> {
  try {
    await dns.lookup(hostname || 'substack.com');
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithAuth(
  url: string,
  auth: AuthConfig,
  options: RequestInit = {},
  fetchOpts: FetchOptions = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('Cookie', `substack.sid=${auth.sid}`);
  headers.set('Content-Type', 'application/json');

  const maxRetries = fetchOpts.maxRetries ?? DEFAULT_MAX_RETRIES;

  if (fetchOpts.verbose) {
    console.error(`[verbose] ${options.method || 'GET'} ${url}`);
  }

  // Offline detection: check connectivity before first request
  try {
    const hostname = new URL(url).hostname;
    const online = await checkOnline(hostname);
    if (!online) {
      throw new Error(
        `You appear to be offline — cannot reach ${hostname}. ` +
        `Check your internet connection and try again.`
      );
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('offline')) throw err;
    // URL parsing or other error — continue with the request
  }

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      const delay = RETRY_DELAYS[Math.min(attempt - 1, RETRY_DELAYS.length - 1)];
      if (fetchOpts.verbose) {
        console.error(`[verbose] Retry ${attempt}/${maxRetries} after ${delay}ms`);
      }
      await sleep(delay);
    }

    const resp = await fetch(url, { ...options, headers, credentials: 'include' });

    if (fetchOpts.verbose) {
      console.error(`[verbose] ${resp.status} ${resp.statusText} <- ${url}`);
    }

    if (resp.ok) {
      return resp;
    }

    const body = await resp.text();

    if (isRetryable(resp.status) && attempt < maxRetries) {
      lastError = new Error(`${resp.status} ${resp.statusText} ${options.method || 'GET'} ${url} — ${body}`);
      continue;
    }

    // Non-retryable error or final attempt
    throw new Error(`${resp.status} ${resp.statusText} ${options.method || 'GET'} ${url} — ${body}`);
  }

  throw lastError || new Error(`Request failed after ${maxRetries} retries`);
}

// --- Pull: fetch a draft and convert to .sub ---

export async function pull(postId: string, auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<{ sub: string; meta: Record<string, unknown> }> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}`, a, {}, fetchOpts);
  const data = await resp.json() as Record<string, unknown>;

  // Use draft_body (unpublished changes) if available, fall back to body (published)
  const pmJsonStr = (data.draft_body || data.body) as string;
  if (!pmJsonStr) {
    throw new Error('No body content found in draft');
  }

  const pmJson = JSON.parse(pmJsonStr);
  const doc = decompile(pmJson);

  // Inject frontmatter from API metadata
  doc.frontmatter = {
    title: data.draft_title as string || data.title as string || undefined,
    subtitle: data.draft_subtitle as string || data.subtitle as string || undefined,
    slug: data.slug as string || undefined,
    audience: (data.audience as string || undefined) as 'everyone' | 'only_paid' | 'founding' | undefined,
    post_id: String(postId),
  };

  // Include section if present
  if (data.section_id) {
    doc.frontmatter.section = String(data.section_id);
  }

  return {
    sub: render(doc),
    meta: data,
  };
}

// --- Push: compile .sub and update draft ---

export async function push(subContent: string, auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<{ postId: string; url: string }> {
  const a = auth || loadAuth();
  const doc = parse(subContent);

  const postId = doc.frontmatter?.post_id;
  const pmJson = emit(doc.body);

  const payload: Record<string, unknown> = {
    draft_body: pmJson,
  };

  if (doc.frontmatter?.title) payload.draft_title = doc.frontmatter.title;
  if (doc.frontmatter?.subtitle) payload.draft_subtitle = doc.frontmatter.subtitle;
  if (doc.frontmatter?.audience) payload.audience = doc.frontmatter.audience;

  // Resolve section name to section_id if provided
  if (doc.frontmatter?.section) {
    try {
      const sections = await getSections(a);
      const section = sections.find(s =>
        s.name.toLowerCase() === doc.frontmatter!.section!.toLowerCase()
      );
      if (section) {
        payload.draft_section_id = section.id;
      }
    } catch {
      // Section resolution failed, continue without it
    }
  }

  let responsePostId: string;

  if (postId) {
    // Update existing draft
    const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}`, a, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }, fetchOpts);
    const data = await resp.json() as Record<string, unknown>;
    responsePostId = String(data.id || postId);
  } else {
    // Create new draft
    const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts`, a, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, fetchOpts);
    const data = await resp.json() as Record<string, unknown>;
    responsePostId = String(data.id);
  }

  return {
    postId: responsePostId,
    url: `${a.baseUrl}/publish/post/${responsePostId}`,
  };
}

// --- Publish / Schedule ---

export async function prepublish(postId: string, auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<Record<string, unknown>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}/prepublish`, a, {}, fetchOpts);
  return await resp.json() as Record<string, unknown>;
}

export async function publish(
  postId: string,
  options: { send?: boolean; shareAutomatically?: boolean } = {},
  auth?: AuthConfig,
  fetchOpts?: FetchOptions,
): Promise<Record<string, unknown>> {
  const a = auth || loadAuth();

  // Run prepublish check first
  await prepublish(postId, a, fetchOpts);

  const payload: Record<string, unknown> = {
    draft_body: undefined, // use existing draft body
    send: options.send ?? true,
    share_automatically: options.shareAutomatically ?? false,
  };

  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}/publish`, a, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, fetchOpts);
  return await resp.json() as Record<string, unknown>;
}

export async function schedule(postId: string, date: string, auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<Record<string, unknown>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}/schedule`, a, {
    method: 'POST',
    body: JSON.stringify({ post_date: date }),
  }, fetchOpts);
  return await resp.json() as Record<string, unknown>;
}

export async function unschedule(postId: string, auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<Record<string, unknown>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}/unschedule`, a, {
    method: 'POST',
    body: JSON.stringify({}),
  }, fetchOpts);
  return await resp.json() as Record<string, unknown>;
}

// --- Sections ---

export async function getSections(auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<Array<{ id: string; name: string }>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/sections`, a, {}, fetchOpts);
  const data = await resp.json() as Array<Record<string, unknown>>;
  return data.map(s => ({
    id: String(s.id),
    name: (s.name || '') as string,
  }));
}

// --- List drafts ---

export async function listDrafts(auth?: AuthConfig, fetchOpts?: FetchOptions): Promise<Array<{ id: string; title: string; updated: string }>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts?limit=20&offset=0`, a, {}, fetchOpts);
  const data = await resp.json() as Array<Record<string, unknown>>;

  return data.map(d => ({
    id: String(d.id),
    title: (d.draft_title || d.title || '(untitled)') as string,
    updated: (d.draft_updated_at || d.updated_at || '') as string,
  }));
}
