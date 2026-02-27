/**
 * SubstackDown Parser
 *
 * Parses .sub files (markdown + @-extensions) into an AST.
 * Hand-rolled line-by-line parser for precise control over round-tripping.
 */

import type { BlockNode, InlineNode, Mark, Frontmatter, SubDocument } from './types.js';

// --- Inline Parser ---

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < text.length) {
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
        nodes.push({ type: 'text', text: inner, marks: [{ type: 'bold' }, { type: 'italic' }] });
        i = end + 3;
        continue;
      }
    }

    // Bold: **text**
    if (text.slice(i, i + 2) === '**') {
      const end = text.indexOf('**', i + 2);
      if (end !== -1) {
        const inner = text.slice(i + 2, end);
        const innerNodes = parseInlineWithMark(inner, { type: 'bold' });
        nodes.push(...innerNodes);
        i = end + 2;
        continue;
      }
    }

    // Italic: *text*
    if (text[i] === '*' && text[i + 1] !== '*') {
      const end = findClosingMark(text, i + 1, '*');
      if (end !== -1) {
        const inner = text.slice(i + 1, end);
        const innerNodes = parseInlineWithMark(inner, { type: 'italic' });
        nodes.push(...innerNodes);
        i = end + 1;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (text.slice(i, i + 2) === '~~') {
      const end = text.indexOf('~~', i + 2);
      if (end !== -1) {
        const inner = text.slice(i + 2, end);
        nodes.push({ type: 'text', text: inner, marks: [{ type: 'strike' }] });
        i = end + 2;
        continue;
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

    // Subscript: ~text~
    if (text[i] === '~' && text[i + 1] !== '~') {
      const end = findClosingMark(text, i + 1, '~');
      if (end !== -1) {
        nodes.push({ type: 'text', text: text.slice(i + 1, end), marks: [{ type: 'subscript' }] });
        i = end + 1;
        continue;
      }
    }

    // Link: [text](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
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

    // Hard break: two trailing spaces + newline or \n
    if (text[i] === '\\' && text[i + 1] === 'n') {
      nodes.push({ type: 'hard_break' });
      i += 2;
      continue;
    }

    // Plain text — consume until next special character
    let end = i + 1;
    while (end < text.length && !'*`~^[@\\'.includes(text[end])) {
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
    if (text[i] === mark && (mark !== '~' || text[i + 1] !== '~')) {
      return i;
    }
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
    if (!/^\w+:\s*/.test(state.lines[i]) && state.lines[i].trim() !== '') { break; }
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
    const match = line.match(/^(\w+):\s*(.*)$/);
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

  consumeLine(state);

  // Self-closing blocks (no @end)
  switch (name) {
    case 'paywall':
      return { type: 'paywall' };
    case 'button':
      return { type: 'button', url: attrs.url || '', text: attrs.text || '' };
    case 'youtube':
      return {
        type: 'youtube',
        videoId: attrs.videoId || '',
        ...(attrs.startTime ? { startTime: parseInt(attrs.startTime) } : {}),
        ...(attrs.endTime ? { endTime: parseInt(attrs.endTime) } : {}),
      };
    case 'tweet':
      return { type: 'tweet', url: attrs.url || '' };
    case 'bluesky':
      return { type: 'bluesky', url: attrs.url || '' };
    case 'spotify':
      return { type: 'spotify', url: attrs.url || '' };
    case 'vimeo':
      return { type: 'vimeo', videoId: attrs.videoId || '' };
    case 'embed-post':
      return { type: 'embed_post', url: attrs.url || '' };
    case 'embed-pub':
      return { type: 'embed_pub', url: attrs.url || '' };
    case 'share':
      return { type: 'share_button', children: [] };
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
        children: parseBlockContent(contentLines),
      };
    case 'callout':
      return { type: 'callout', children: parseBlockContent(contentLines) };
    case 'subscribe':
      return { type: 'subscribe', children: parseInline(contentLines.join('\n')) };
    case 'footnote': {
      const num = parseInt(attrs[''] || attrStr || '0');
      return { type: 'footnote', number: num, children: parseBlockContent(contentLines) };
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
      };
    }
    case 'gallery': {
      const images = contentLines
        .map(l => l.match(/^!\[([^\]]*)\]\(([^)]+)\)/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map(m => ({ src: m[2], alt: m[1] || undefined }));
      return { type: 'gallery', images };
    }
    case 'latex':
      return { type: 'latex_block', text: contentLines.join('\n') };
    default:
      return { type: 'generic_embed', name, attrs };
  }
}

function parseBlockContent(lines: string[]): BlockNode[] {
  const state: ParseState = { lines, pos: 0 };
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
      consumeLine(state);
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        children: parseInline(headingMatch[2]),
      });
      continue;
    }

    // Horizontal rule: ---
    if (/^-{3,}\s*$/.test(line) || /^\*{3,}\s*$/.test(line) || /^_{3,}\s*$/.test(line)) {
      consumeLine(state);
      blocks.push({ type: 'horizontal_rule' });
      continue;
    }

    // Fenced code block: ```lang
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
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
      });
      continue;
    }

    // Blockquote: > text
    if (line.startsWith('> ') || line === '>') {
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
        children: parseBlockContent(quoteLines),
      });
      continue;
    }

    // Unordered list: - text or * text
    if (/^[\-\*]\s+/.test(line)) {
      blocks.push(parseList(state, 'bullet'));
      continue;
    }

    // Ordered list: 1. text
    if (/^\d+\.\s+/.test(line)) {
      blocks.push(parseList(state, 'ordered'));
      continue;
    }

    // Paragraph: collect lines until blank line or special block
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
      });
    }
  }

  return blocks;
}

function parseList(state: ParseState, kind: 'bullet' | 'ordered'): BlockNode {
  const items: BlockNode[] = [];
  const pattern = kind === 'bullet' ? /^[\-\*]\s+/ : /^\d+\.\s+/;
  let start = 1;

  if (kind === 'ordered') {
    const firstLine = peekLine(state)!;
    const numMatch = firstLine.match(/^(\d+)\./);
    if (numMatch) start = parseInt(numMatch[1]);
  }

  while (state.pos < state.lines.length) {
    const line = peekLine(state)!;
    if (!pattern.test(line) && !/^\s+/.test(line)) break;
    if (line.trim() === '') break;

    if (pattern.test(line)) {
      consumeLine(state);
      const content = line.replace(pattern, '');
      const itemLines = [content];

      // Collect continuation lines (indented)
      while (state.pos < state.lines.length) {
        const nextLine = peekLine(state)!;
        if (nextLine.startsWith('  ') && !pattern.test(nextLine)) {
          itemLines.push(consumeLine(state).slice(2));
        } else {
          break;
        }
      }

      items.push({
        type: 'list_item',
        children: parseBlockContent(itemLines),
      });
    } else {
      break;
    }
  }

  if (kind === 'bullet') {
    return { type: 'bullet_list', children: items };
  }
  return { type: 'ordered_list', start, children: items };
}

// --- Main Parser ---

export function parse(input: string): SubDocument {
  const lines = input.split('\n');
  const state: ParseState = { lines, pos: 0 };

  const frontmatter = parseFrontmatter(state);
  const children = parseBlocks(state);

  return {
    frontmatter,
    body: { type: 'doc', children },
  };
}
