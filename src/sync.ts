/**
 * Substack Sync — push/pull drafts via the internal API
 *
 * Authentication: uses the `substack.sid` cookie from your browser session.
 * Store it in ~/.substackdown/auth.json or pass via SUBSTACK_SID env var.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { parse } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';

const CONFIG_DIR = join(homedir(), '.substackdown');
const AUTH_FILE = join(CONFIG_DIR, 'auth.json');

export interface AuthConfig {
  sid: string;
  baseUrl: string; // e.g. https://transpacific.substack.com
}

export function loadAuth(): AuthConfig {
  const sid = process.env.SUBSTACK_SID;
  const baseUrl = process.env.SUBSTACK_URL;

  if (sid && baseUrl) {
    return { sid, baseUrl };
  }

  if (!existsSync(AUTH_FILE)) {
    throw new Error(
      `No auth configured. Run: substackdown auth <your-publication-url>\n` +
      `Or set SUBSTACK_SID and SUBSTACK_URL env vars.\n` +
      `To get your SID: open Substack in Chrome -> DevTools -> Application -> Cookies -> copy "substack.sid" value`
    );
  }

  const config = JSON.parse(readFileSync(AUTH_FILE, 'utf-8'));
  return config;
}

export function saveAuth(config: AuthConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(AUTH_FILE, JSON.stringify(config, null, 2));
}

async function fetchWithAuth(url: string, auth: AuthConfig, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('Cookie', `substack.sid=${auth.sid}`);
  headers.set('Content-Type', 'application/json');

  const resp = await fetch(url, { ...options, headers, credentials: 'include' });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`API error ${resp.status}: ${body}`);
  }
  return resp;
}

// --- Pull: fetch a draft and convert to .sub ---

export async function pull(postId: string, auth?: AuthConfig): Promise<{ sub: string; meta: Record<string, unknown> }> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}`, a);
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
    audience: (data.audience as string || undefined) as 'everyone' | 'paid' | undefined,
    post_id: String(postId),
  };

  return {
    sub: render(doc),
    meta: data,
  };
}

// --- Push: compile .sub and update draft ---

export async function push(subContent: string, auth?: AuthConfig): Promise<{ postId: string; url: string }> {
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

  let responsePostId: string;

  if (postId) {
    // Update existing draft
    const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts/${postId}`, a, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await resp.json() as Record<string, unknown>;
    responsePostId = String(data.id || postId);
  } else {
    // Create new draft
    const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts`, a, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await resp.json() as Record<string, unknown>;
    responsePostId = String(data.id);
  }

  return {
    postId: responsePostId,
    url: `${a.baseUrl}/publish/post/${responsePostId}`,
  };
}

// --- List drafts ---

export async function listDrafts(auth?: AuthConfig): Promise<Array<{ id: string; title: string; updated: string }>> {
  const a = auth || loadAuth();
  const resp = await fetchWithAuth(`${a.baseUrl}/api/v1/drafts?limit=20&offset=0`, a);
  const data = await resp.json() as Array<Record<string, unknown>>;

  return data.map(d => ({
    id: String(d.id),
    title: (d.draft_title || d.title || '(untitled)') as string,
    updated: (d.draft_updated_at || d.updated_at || '') as string,
  }));
}
