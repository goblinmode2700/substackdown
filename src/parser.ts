/**
 * SubstackDown Parser
 *
 * Parses .sub files (markdown + @-extensions) into an AST.
 * Hand-rolled line-by-line parser for precise control over round-tripping.
 */

import type { BlockNode, InlineNode, Mark, Frontmatter, SubDocument } from './types.js';

// --- Inline Parser ---

// Characters that can be escaped with backslash
const ESCAPABLE = new Set(['*', '`', '~', '[', '@', '\\', '^']);

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < text.length) {
    // Escape sequences: \* \` \~ \[ \@ \\ \^
    if (text[i] === '\\' && i + 1 < text.length && ESCAPABLE.has(text[i + 1])) {
      const ch = text[i + 1];
      const existing = nodes[nodes.length - 1];
      if (existing && existing.type === 'text' && (!existing.marks || existing.marks.length === 0)) {
        existing.text += ch;
      } else {
        nodes.push({ type: 'text', text: ch });
      }
      i += 2;
      continue;
    }

    // Footnote reference: ^[N]
    if (text[i] === '^' && text[i + 1] === '[') {
      const end = text.indexOf(']', i + 2);
      if (end !== -1) {
        const num = parseInt(text.slice(i + 2, end), 10);
        if (!isNaN(num)) {
          nodes.push({ type: 'footnote_ref', number: num });
          i = end + 1;
          continue;
        }
      }
    }

    // Superscript: ^text^ (not ^[N] footnote ref)
    if (text[i] === '^' && text[i + 1] !== '[') {
      const end = findClosingMark(text, i + 1, '^');
      if (end !== -1 && end > i + 1) {
        const inner = text.slice(i + 1, end);
        // Require non-space after opening and before closing
        if (inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          nodes.push({ type: 'text', text: inner, marks: [{ type: 'superscript' }] });
          i = end + 1;
          continue;
        }
      }
    }

    // Inline latex: @latex(...)
    if (text.slice(i, i + 7) === '@latex(') {
      const end = findMatchingParen(text, i + 6);
      if (end !== -1) {
        nodes.push({ type: 'inline_latex', text: text.slice(i + 7, end) });
        i = end + 1;
        continue;
      }
    }

    // Bold+Italic: ***text***
    if (text.slice(i, i + 3) === '***') {
      const end = text.indexOf('***', i + 3);
      if (end !== -1) {
        const inner = text.slice(i + 3, end);
        // Require non-space after opening and before closing
        if (inner.length > 0 && inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          nodes.push({ type: 'text', text: inner, marks: [{ type: 'bold' }, { type: 'italic' }] });
          i = end + 3;
          continue;
        }
      }
    }

    // Bold: **text**
    if (text.slice(i, i + 2) === '**') {
      const end = findClosingDouble(text, i + 2, '**');
      if (end !== -1) {
        const inner = text.slice(i + 2, end);
        // Require non-space after opening and before closing
        if (inner.length > 0 && inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          const innerNodes = parseInlineWithMark(inner, { type: 'bold' });
          nodes.push(...innerNodes);
          i = end + 2;
          continue;
        }
      }
    }

    // Italic: *text*  (not ** which is bold)
    if (text[i] === '*' && text[i + 1] !== '*') {
      const end = findClosingMark(text, i + 1, '*');
      if (end !== -1 && end > i + 1) {
        const inner = text.slice(i + 1, end);
        // Require non-space after opening and before closing
        if (inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          const innerNodes = parseInlineWithMark(inner, { type: 'italic' });
          nodes.push(...innerNodes);
          i = end + 1;
          continue;
        }
      }
    }

    // Strikethrough: ~~text~~
    if (text.slice(i, i + 2) === '~~') {
      const end = findClosingDouble(text, i + 2, '~~');
      if (end !== -1) {
        const inner = text.slice(i + 2, end);
        // Require non-space after opening and before closing
        if (inner.length > 0 && inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          nodes.push({ type: 'text', text: inner, marks: [{ type: 'strike' }] });
          i = end + 2;
          continue;
        }
      }
    }

    // Inline code: `text`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end !== -1) {
        nodes.push({ type: 'text', text: text.slice(i + 1, end), marks: [{ type: 'code' }] });
        i = end + 1;
        continue;
      }
    }

    // Subscript: ~text~ (not ~~ which is strikethrough)
    if (text[i] === '~' && text[i + 1] !== '~') {
      const end = findClosingMark(text, i + 1, '~');
      if (end !== -1 && end > i + 1) {
        const inner = text.slice(i + 1, end);
        if (inner[0] !== ' ' && inner[inner.length - 1] !== ' ') {
          nodes.push({ type: 'text', text: inner, marks: [{ type: 'subscript' }] });
          i = end + 1;
          continue;
        }
      }
    }

    // Link: [text](url)
    if (text[i] === '[') {
      const closeBracket = findClosingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen !== -1) {
          const linkText = text.slice(i + 1, closeBracket);
          const href = text.slice(closeBracket + 2, closeParen);
          // Parse inner marks within link text
          const innerNodes = parseInlineWithMark(linkText, { type: 'link', href });
          nodes.push(...innerNodes);
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Hard break: two trailing spaces + line break, or <br>
    if (text.slice(i, i + 4) === '<br>') {
      nodes.push({ type: 'hard_break' });
      i += 4;
      continue;
    }

    // Plain text — consume until next special character
    let end = i + 1;
    while (end < text.length && !'*`~^[@\\<'.includes(text[end])) {
      end++;
    }
    const existing = nodes[nodes.length - 1];
    if (existing && existing.type === 'text' && (!existing.marks || existing.marks.length === 0)) {
      existing.text += text.slice(i, end);
    } else {
      nodes.push({ type: 'text', text: text.slice(i, end) });
    }
    i = end;
  }

  return nodes;
}

function parseInlineWithMark(text: string, mark: Mark): InlineNode[] {
  const inner = parseInline(text);
  return inner.map(node => {
    if (node.type === 'text') {
      return { ...node, marks: [...(node.marks || []), mark] };
    }
    return node;
  });
}

function findClosingMark(text: string, start: number, mark: string): number {
  for (let i = start; i < text.length; i++) {
    // Skip escaped characters
    if (text[i] === '\\' && i + 1 < text.length && ESCAPABLE.has(text[i + 1])) {
      i++; // skip next char
      continue;
    }
    if (text[i] === mark) {
      // For ~ make sure it's not ~~ (strikethrough)
      if (mark === '~' && text[i + 1] === '~') continue;
      // For * make sure it's not ** (bold)
      if (mark === '*' && text[i + 1] === '*') continue;
      return i;
    }
  }
  return -1;
}

function findClosingDouble(text: string, start: number, marker: string): number {
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '\\' && i + 1 < text.length && ESCAPABLE.has(text[i + 1])) {
      i++;
      continue;
    }
    if (text.slice(i, i + 2) === marker) {
      // For ** make sure it's not *** (bold+italic)
      if (marker === '**' && text[i + 2] === '*') continue;
      return i;
    }
  }
  return -1;
}

function findClosingBracket(text: string, openPos: number): number {
  let depth = 1;
  for (let i = openPos + 1; i < text.length; i++) {
    if (text[i] === '\\' && i + 1 < text.length) { i++; continue; }
    if (text[i] === '[') depth++;
    if (text[i] === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function findMatchingParen(text: string, openPos: number): number {
  let depth = 1;
  for (let i = openPos + 1; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// --- Block Parser ---

interface ParseState {
  lines: string[];
  pos: number;
  lineOffset: number; // offset to add for source line numbers (1-based)
}

function currentSourceLine(state: ParseState): number {
  return state.pos + state.lineOffset;
}

function peekLine(state: ParseState): string | null {
  return state.pos < state.lines.length ? state.lines[state.pos] : null;
}

function consumeLine(state: ParseState): string {
  return state.lines[state.pos++];
}

function parseFrontmatter(state: ParseState): Frontmatter | undefined {
  if (peekLine(state) !== '---') return undefined;

  // Look ahead to make sure there's a closing --- with key: value lines between
  let hasClosing = false;
  for (let i = state.pos + 1; i < state.lines.length; i++) {
    if (state.lines[i] === '---') { hasClosing = true; break; }
    if (!/^\w[\w_]*:\s*/.test(state.lines[i]) && state.lines[i].trim() !== '') { break; }
  }
  if (!hasClosing) return undefined;

  consumeLine(state); // opening ---
  const fm: Frontmatter = {};
  while (state.pos < state.lines.length) {
    const line = peekLine(state)!;
    if (line === '---') {
      consumeLine(state);
      return fm;
    }
    consumeLine(state);
    const match = line.match(/^(\w[\w_]*):\s*(.*)$/);
    if (match) {
      fm[match[1]] = match[2];
    }
  }
  return fm;
}

function parseAtBlockAttrs(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  // Parse key=value pairs, handling quoted values and comma-separated unquoted values
  const re = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^,)]+))/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1]] = (m[2] ?? m[3] ?? m[4]).trim();
  }
  return attrs;
}

function parseAtBlock(state: ParseState): BlockNode | null {
  const line = peekLine(state)!;
  const match = line.match(/^@(\w[\w-]*)\s*(?:\(([^)]*)\))?\s*$/);
  if (!match) return null;

  const name = match[1];
  const attrStr = match[2] || '';
  const attrs = parseAtBlockAttrs(attrStr);
  const sl = currentSourceLine(state);

  consumeLine(state);

  // Self-closing blocks (no @end)
  switch (name) {
    case 'paywall':
      return { type: 'paywall', sourceLine: sl };
    case 'button':
      return { type: 'button', url: attrs.url || '', text: attrs.text || '', sourceLine: sl };
    case 'youtube':
      return {
        type: 'youtube',
        videoId: attrs.videoId || '',
        ...(attrs.startTime ? { startTime: parseInt(attrs.startTime) } : {}),
        ...(attrs.endTime ? { endTime: parseInt(attrs.endTime) } : {}),
        sourceLine: sl,
      };
    case 'tweet':
      return { type: 'tweet', url: attrs.url || '', sourceLine: sl };
    case 'bluesky':
      return { type: 'bluesky', url: attrs.url || '', sourceLine: sl };
    case 'spotify':
      return { type: 'spotify', url: attrs.url || '', sourceLine: sl };
    case 'vimeo':
      return { type: 'vimeo', videoId: attrs.videoId || '', sourceLine: sl };
    case 'embed-post':
      return { type: 'embed_post', url: attrs.url || '', sourceLine: sl };
    case 'embed-pub':
      return { type: 'embed_pub', url: attrs.url || '', sourceLine: sl };
    case 'share':
      return { type: 'share_button', children: [], sourceLine: sl };
  }

  // Content blocks (have @end)
  const contentLines: string[] = [];
  while (state.pos < state.lines.length) {
    const nextLine = peekLine(state)!;
    if (nextLine.trim() === '@end') {
      consumeLine(state);
      break;
    }
    contentLines.push(consumeLine(state));
  }

  switch (name) {
    case 'pullquote':
      return {
        type: 'pullquote',
        attrs: { align: attrs.align, color: attrs.color },
        children: parseBlockContent(contentLines, sl + 1),
        sourceLine: sl,
      };
    case 'callout':
      return { type: 'callout', children: parseBlockContent(contentLines, sl + 1), sourceLine: sl };
    case 'subscribe':
      return { type: 'subscribe', children: parseInline(contentLines.join('\n')), sourceLine: sl };
    case 'footnote': {
      const num = parseInt(attrs[''] || attrStr || '0');
      return { type: 'footnote', number: num, children: parseBlockContent(contentLines, sl + 1), sourceLine: sl };
    }
    case 'image': {
      const caption = contentLines.length > 0 ? parseInline(contentLines.join('\n')) : undefined;
      return {
        type: 'image',
        src: attrs.src || '',
        alt: attrs.alt,
        width: attrs.width ? parseInt(attrs.width) : undefined,
        height: attrs.height ? parseInt(attrs.height) : undefined,
        caption: caption && caption.length > 0 ? caption : undefined,
        sourceLine: sl,
      };
    }
    case 'gallery': {
      const images = contentLines
        .map(l => l.match(/^!\[([^\]]*)\]\(([^)]+)\)/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map(m => ({ src: m[2], alt: m[1] || undefined }));
      return { type: 'gallery', images, sourceLine: sl };
    }
    case 'latex':
      return { type: 'latex_block', text: contentLines.join('\n'), sourceLine: sl };
    default:
      return { type: 'generic_embed', name, attrs, sourceLine: sl };
  }
}

function parseBlockContent(lines: string[], lineOffset: number = 1): BlockNode[] {
  const state: ParseState = { lines, pos: 0, lineOffset };
  return parseBlocks(state);
}

function parseBlocks(state: ParseState): BlockNode[] {
  const blocks: BlockNode[] = [];

  while (state.pos < state.lines.length) {
    const line = peekLine(state)!;

    // Skip blank lines
    if (line.trim() === '') {
      consumeLine(state);
      continue;
    }

    // @-block
    if (line.startsWith('@')) {
      const block = parseAtBlock(state);
      if (block) {
        blocks.push(block);
        continue;
      }
    }

    // Heading: # text
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const sl = currentSourceLine(state);
      consumeLine(state);
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        children: parseInline(headingMatch[2]),
        sourceLine: sl,
      });
      continue;
    }

    // Horizontal rule: ---
    if (/^-{3,}\s*$/.test(line) || /^\*{3,}\s*$/.test(line) || /^_{3,}\s*$/.test(line)) {
      const sl = currentSourceLine(state);
      consumeLine(state);
      blocks.push({ type: 'horizontal_rule', sourceLine: sl });
      continue;
    }

    // Fenced code block: ```lang
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const sl = currentSourceLine(state);
      consumeLine(state);
      const codeLines: string[] = [];
      while (state.pos < state.lines.length) {
        const codeLine = peekLine(state)!;
        if (codeLine.startsWith('```')) {
          consumeLine(state);
          break;
        }
        codeLines.push(consumeLine(state));
      }
      blocks.push({
        type: 'code_block',
        language: lang || 'plaintext',
        text: codeLines.join('\n'),
        sourceLine: sl,
      });
      continue;
    }

    // Blockquote: > text
    if (line.startsWith('> ') || line === '>') {
      const sl = currentSourceLine(state);
      const quoteLines: string[] = [];
      while (state.pos < state.lines.length) {
        const ql = peekLine(state)!;
        if (ql.startsWith('> ')) {
          quoteLines.push(consumeLine(state).slice(2));
        } else if (ql === '>') {
          quoteLines.push(consumeLine(state).slice(1));
        } else {
          break;
        }
      }
      blocks.push({
        type: 'blockquote',
        children: parseBlockContent(quoteLines, sl),
        sourceLine: sl,
      });
      continue;
    }

    // Unordered list: - text or * text (but not --- or *** horizontal rules)
    if (/^[\-\*]\s+/.test(line) && !/^-{3,}\s*$/.test(line) && !/^\*{3,}\s*$/.test(line)) {
      blocks.push(parseList(state, 'bullet'));
      continue;
    }

    // Ordered list: 1. text
    if (/^\d+\.\s+/.test(line)) {
      blocks.push(parseList(state, 'ordered'));
      continue;
    }

    // Paragraph: collect lines until blank line or special block
    const sl = currentSourceLine(state);
    const paraLines: string[] = [];
    while (state.pos < state.lines.length) {
      const pl = peekLine(state)!;
      if (
        pl.trim() === '' ||
        pl.startsWith('#') ||
        pl.startsWith('```') ||
        pl.startsWith('> ') ||
        pl.startsWith('@') ||
        /^-{3,}\s*$/.test(pl) ||
        /^\*{3,}\s*$/.test(pl) ||
        /^_{3,}\s*$/.test(pl) ||
        /^[\-\*]\s+/.test(pl) ||
        /^\d+\.\s+/.test(pl)
      ) {
        break;
      }
      paraLines.push(consumeLine(state));
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        children: parseInline(paraLines.join('\n')),
        sourceLine: sl,
      });
    }
  }

  return blocks;
}

function parseList(state: ParseState, kind: 'bullet' | 'ordered'): BlockNode {
  const items: BlockNode[] = [];
  const topPattern = kind === 'bullet' ? /^[\-\*]\s+/ : /^\d+\.\s+/;
  let start = 1;
  const sl = currentSourceLine(state);

  if (kind === 'ordered') {
    const firstLine = peekLine(state)!;
    const numMatch = firstLine.match(/^(\d+)\./);
    if (numMatch) start = parseInt(numMatch[1]);
  }

  while (state.pos < state.lines.length) {
    const line = peekLine(state)!;
    if (!topPattern.test(line)) break;
    if (line.trim() === '') break;

    const itemSl = currentSourceLine(state);
    consumeLine(state);
    const content = line.replace(topPattern, '');
    const itemLines = [content];

    // Collect continuation lines (indented by 2+ spaces)
    // Also detect nested lists (indented - or N.)
    while (state.pos < state.lines.length) {
      const nextLine = peekLine(state)!;
      if (nextLine.startsWith('  ') && !topPattern.test(nextLine)) {
        itemLines.push(consumeLine(state).slice(2));
      } else {
        break;
      }
    }

    items.push({
      type: 'list_item',
      children: parseBlockContent(itemLines, itemSl),
      sourceLine: itemSl,
    });
  }

  if (kind === 'bullet') {
    return { type: 'bullet_list', children: items, sourceLine: sl };
  }
  return { type: 'ordered_list', start, children: items, sourceLine: sl };
}

// --- Main Parser ---

export function parse(input: string): SubDocument {
  const lines = input.split('\n');
  const state: ParseState = { lines, pos: 0, lineOffset: 1 };

  const frontmatter = parseFrontmatter(state);
  const children = parseBlocks(state);

  return {
    frontmatter,
    body: { type: 'doc', children },
  };
}
