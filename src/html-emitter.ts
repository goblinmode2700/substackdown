/**
 * HTML Emitter — AST -> Substack-styled HTML
 *
 * Produces HTML that visually matches Substack's published post rendering.
 */

import type { BlockNode, InlineNode, Mark } from './types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMark(mark: Mark, inner: string): string {
  switch (mark.type) {
    case 'bold': return `<strong>${inner}</strong>`;
    case 'italic': return `<em>${inner}</em>`;
    case 'code': return `<code class="inline-code">${inner}</code>`;
    case 'strike': return `<del>${inner}</del>`;
    case 'subscript': return `<sub>${inner}</sub>`;
    case 'superscript': return `<sup>${inner}</sup>`;
    case 'link': return `<a href="${escapeHtml(mark.href)}" target="_blank" rel="noopener">${inner}</a>`;
  }
}

function renderInlineNode(node: InlineNode): string {
  switch (node.type) {
    case 'text': {
      let html = escapeHtml(node.text).replace(/\n/g, '<br>');
      if (node.marks) {
        for (const mark of node.marks) {
          html = renderMark(mark, html);
        }
      }
      return html;
    }
    case 'hard_break':
      return '<br>';
    case 'footnote_ref':
      return `<sup class="footnote-ref"><a href="#fn-${node.number}">[${node.number}]</a></sup>`;
    case 'inline_latex':
      return `<span class="latex-inline">${escapeHtml(node.text)}</span>`;
  }
}

function renderInline(nodes: InlineNode[]): string {
  return nodes.map(renderInlineNode).join('');
}

export function renderBlockToHtml(node: BlockNode): string {
  switch (node.type) {
    case 'doc':
      return node.children.map(renderBlockToHtml).join('\n');

    case 'paragraph':
      return `<p>${renderInline(node.children)}</p>`;

    case 'heading':
      return `<h${node.level}>${renderInline(node.children)}</h${node.level}>`;

    case 'blockquote':
      return `<blockquote>${node.children.map(renderBlockToHtml).join('\n')}</blockquote>`;

    case 'bullet_list':
      return `<ul>${node.children.map(renderBlockToHtml).join('\n')}</ul>`;

    case 'ordered_list':
      return `<ol start="${node.start}">${node.children.map(renderBlockToHtml).join('\n')}</ol>`;

    case 'list_item':
      return `<li>${node.children.map(renderBlockToHtml).join('\n')}</li>`;

    case 'code_block':
      return `<pre class="code-block"><div class="code-lang">${escapeHtml(node.language)}</div><code>${escapeHtml(node.text)}</code></pre>`;

    case 'horizontal_rule':
      return '<hr>';

    case 'pullquote':
      return `<div class="pullquote">${node.children.map(renderBlockToHtml).join('\n')}</div>`;

    case 'callout':
      return `<div class="callout">${node.children.map(renderBlockToHtml).join('\n')}</div>`;

    case 'paywall':
      return `<div class="paywall-divider"><div class="paywall-line"></div><span class="paywall-label">Paywall</span><div class="paywall-line"></div></div>`;

    case 'subscribe':
      return `<div class="subscribe-widget"><div class="subscribe-inner">${renderInline(node.children)}</div><button class="subscribe-btn">Subscribe</button></div>`;

    case 'button':
      return `<div class="button-wrapper"><a href="${escapeHtml(node.url)}" class="substack-button">${escapeHtml(node.text)}</a></div>`;

    case 'share_button':
      return `<div class="share-button"><button class="share-btn">Share</button></div>`;

    case 'image': {
      const alt = node.alt ? ` alt="${escapeHtml(node.alt)}"` : '';
      const caption = node.caption && node.caption.length > 0
        ? `<figcaption>${renderInline(node.caption)}</figcaption>`
        : '';
      return `<figure class="captioned-image"><img src="${escapeHtml(node.src)}"${alt} loading="lazy">${caption}</figure>`;
    }

    case 'gallery':
      return `<div class="image-gallery">${node.images.map(img =>
        `<img src="${escapeHtml(img.src)}"${img.alt ? ` alt="${escapeHtml(img.alt)}"` : ''} loading="lazy">`
      ).join('')}</div>`;

    case 'youtube':
      return `<div class="embed youtube-embed"><iframe src="https://www.youtube.com/embed/${escapeHtml(node.videoId)}${node.startTime ? `?start=${node.startTime}` : ''}" frameborder="0" allowfullscreen></iframe><div class="embed-label">YouTube</div></div>`;

    case 'tweet':
      return `<div class="embed tweet-embed"><div class="embed-placeholder">Tweet: ${escapeHtml(node.url)}</div></div>`;

    case 'bluesky':
      return `<div class="embed bluesky-embed"><div class="embed-placeholder">Bluesky: ${escapeHtml(node.url)}</div></div>`;

    case 'spotify':
      return `<div class="embed spotify-embed"><div class="embed-placeholder">Spotify: ${escapeHtml(node.url)}</div></div>`;

    case 'vimeo':
      return `<div class="embed vimeo-embed"><iframe src="https://player.vimeo.com/video/${escapeHtml(node.videoId)}" frameborder="0" allowfullscreen></iframe></div>`;

    case 'embed_post':
      return `<div class="embed post-embed"><div class="embed-placeholder">Substack Post: ${escapeHtml(node.url)}</div></div>`;

    case 'embed_pub':
      return `<div class="embed pub-embed"><div class="embed-placeholder">Publication: ${escapeHtml(node.url)}</div></div>`;

    case 'footnote':
      return `<div class="footnote" id="fn-${node.number}"><span class="fn-num">${node.number}.</span> ${node.children.map(renderBlockToHtml).join('\n')}</div>`;

    case 'latex_block':
      return `<div class="latex-block">${escapeHtml(node.text)}</div>`;

    case 'generic_embed':
      return `<div class="embed generic-embed"><div class="embed-placeholder">@${escapeHtml(node.name)}</div></div>`;
  }
}

export const SUBSTACK_CSS = `
:root {
  --text-primary: #1a1a1a;
  --text-secondary: #6b6b6b;
  --bg-primary: #ffffff;
  --bg-secondary: #f7f7f7;
  --accent: #ff6719;
  --border: #e5e5e5;
  --link: #0969da;
  --font-serif: 'Georgia', 'Times New Roman', serif;
  --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  --font-mono: 'SF Mono', 'Fira Code', 'Fira Mono', 'Roboto Mono', monospace;
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: var(--font-serif);
  font-size: 18px;
  line-height: 1.7;
  color: var(--text-primary);
  background: var(--bg-primary);
  max-width: 680px;
  margin: 0 auto;
  padding: 40px 20px;
  -webkit-font-smoothing: antialiased;
}

h1, h2, h3, h4, h5, h6 {
  font-family: var(--font-sans);
  font-weight: 700;
  line-height: 1.3;
  margin: 1.8em 0 0.6em;
  color: var(--text-primary);
}

h1 { font-size: 2em; margin-top: 1em; }
h2 { font-size: 1.5em; }
h3 { font-size: 1.25em; }

p {
  margin: 0 0 1.2em;
}

a {
  color: var(--link);
  text-decoration: underline;
  text-decoration-color: rgba(9, 105, 218, 0.3);
  text-underline-offset: 2px;
}
a:hover { text-decoration-color: var(--link); }

strong { font-weight: 700; }
em { font-style: italic; }
del { text-decoration: line-through; color: var(--text-secondary); }

code.inline-code {
  font-family: var(--font-mono);
  font-size: 0.85em;
  background: var(--bg-secondary);
  padding: 2px 6px;
  border-radius: 3px;
  color: #d63384;
}

pre.code-block {
  background: #282c34;
  color: #abb2bf;
  border-radius: 6px;
  padding: 20px;
  margin: 1.5em 0;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 14px;
  line-height: 1.6;
  position: relative;
}

pre.code-block code {
  font-family: inherit;
  font-size: inherit;
  background: none;
  padding: 0;
  color: inherit;
}

pre.code-block .code-lang {
  position: absolute;
  top: 8px;
  right: 12px;
  font-size: 11px;
  color: #636d83;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

blockquote {
  border-left: 3px solid var(--text-primary);
  margin: 1.5em 0;
  padding: 0.2em 0 0.2em 1.2em;
  color: var(--text-primary);
}

blockquote p { margin-bottom: 0.6em; }
blockquote p:last-child { margin-bottom: 0; }

ul, ol {
  margin: 1em 0;
  padding-left: 1.8em;
}

li {
  margin-bottom: 0.4em;
}

li p { margin-bottom: 0.3em; }

hr {
  border: none;
  border-top: 1px solid var(--border);
  margin: 2em 0;
}

/* Substack-specific widgets */

.pullquote {
  border-left: none;
  margin: 2em 0;
  padding: 0.5em 0;
  text-align: center;
  font-size: 1.4em;
  line-height: 1.5;
  font-style: italic;
  color: var(--text-primary);
}

.pullquote p { margin-bottom: 0; }

.callout {
  background: #fef3e2;
  border-left: 4px solid var(--accent);
  border-radius: 0 6px 6px 0;
  padding: 16px 20px;
  margin: 1.5em 0;
}

.callout p:last-child { margin-bottom: 0; }

.paywall-divider {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 2.5em 0;
}

.paywall-line {
  flex: 1;
  height: 1px;
  background: var(--accent);
}

.paywall-label {
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: var(--accent);
  white-space: nowrap;
}

.subscribe-widget {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 24px;
  margin: 2em 0;
  text-align: center;
}

.subscribe-inner {
  font-family: var(--font-sans);
  font-size: 15px;
  color: var(--text-secondary);
  margin-bottom: 16px;
}

.subscribe-btn, .substack-button {
  font-family: var(--font-sans);
  font-size: 15px;
  font-weight: 600;
  color: white;
  background: var(--accent);
  border: none;
  border-radius: 4px;
  padding: 10px 28px;
  cursor: pointer;
  text-decoration: none;
  display: inline-block;
}

.button-wrapper {
  text-align: center;
  margin: 1.5em 0;
}

.share-button {
  text-align: center;
  margin: 1.5em 0;
}

.share-btn {
  font-family: var(--font-sans);
  font-size: 14px;
  font-weight: 500;
  color: var(--text-secondary);
  background: white;
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 8px 20px;
  cursor: pointer;
}

figure.captioned-image {
  margin: 1.5em 0;
  text-align: center;
}

figure.captioned-image img {
  max-width: 100%;
  height: auto;
  border-radius: 4px;
}

figure.captioned-image figcaption {
  font-family: var(--font-sans);
  font-size: 14px;
  color: var(--text-secondary);
  margin-top: 8px;
  line-height: 1.4;
}

.image-gallery {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 8px;
  margin: 1.5em 0;
}

.image-gallery img {
  width: 100%;
  height: auto;
  border-radius: 4px;
  object-fit: cover;
}

.embed {
  margin: 1.5em 0;
  border-radius: 8px;
  overflow: hidden;
}

.embed iframe {
  width: 100%;
  aspect-ratio: 16/9;
  border: none;
}

.embed-placeholder {
  background: var(--bg-secondary);
  border: 1px dashed var(--border);
  border-radius: 8px;
  padding: 24px;
  text-align: center;
  font-family: var(--font-sans);
  font-size: 14px;
  color: var(--text-secondary);
}

.embed-label {
  font-family: var(--font-sans);
  font-size: 11px;
  color: var(--text-secondary);
  text-align: center;
  padding: 4px;
}

.footnote {
  font-size: 0.9em;
  color: var(--text-secondary);
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 2em;
}

.footnote .fn-num {
  font-weight: 700;
  color: var(--text-primary);
  margin-right: 4px;
}

.footnote-ref a {
  color: var(--accent);
  text-decoration: none;
  font-size: 0.85em;
}

.latex-block, .latex-inline {
  font-family: var(--font-mono);
  background: var(--bg-secondary);
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 0.9em;
}

.latex-block {
  display: block;
  padding: 16px;
  margin: 1.5em 0;
  text-align: center;
}

/* Frontmatter display */
.frontmatter {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px 20px;
  margin-bottom: 2em;
  font-family: var(--font-sans);
  font-size: 13px;
}

.frontmatter dt {
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-size: 11px;
  margin-top: 8px;
}

.frontmatter dt:first-child { margin-top: 0; }

.frontmatter dd {
  color: var(--text-primary);
  margin-left: 0;
  font-size: 14px;
}
`;

export function renderDocumentToHtml(body: BlockNode & { type: 'doc' }, frontmatter?: Record<string, string | undefined>): string {
  let fmHtml = '';
  if (frontmatter && Object.keys(frontmatter).length > 0) {
    const entries = Object.entries(frontmatter)
      .filter(([_, v]) => v !== undefined)
      .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v!)}</dd>`)
      .join('');
    fmHtml = `<dl class="frontmatter">${entries}</dl>`;
  }

  const bodyHtml = renderBlockToHtml(body);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>${SUBSTACK_CSS}</style>
</head>
<body>
${fmHtml}
${bodyHtml}
</body>
</html>`;
}
