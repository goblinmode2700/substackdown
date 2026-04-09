import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser.js';
import type { SubDocument, BlockNode, InlineNode } from './types.js';

// We test the markdown export by importing the functions from the compiled CLI.
// Since exportToMarkdown is defined inline in cli.ts, we replicate the core logic here
// to test the conversion pipeline independently.

// Inline conversion (mirrors cli.ts)
function inlineToMarkdown(nodes: InlineNode[]): string {
  return nodes.map(node => {
    switch (node.type) {
      case 'text': {
        let text = node.text;
        if (node.marks) {
          for (const mark of [...node.marks].reverse()) {
            switch (mark.type) {
              case 'bold': text = `**${text}**`; break;
              case 'italic': text = `*${text}*`; break;
              case 'code': text = `\`${text}\``; break;
              case 'strike': text = `~~${text}~~`; break;
              case 'subscript': text = `<sub>${text}</sub>`; break;
              case 'superscript': text = `<sup>${text}</sup>`; break;
              case 'link': text = `[${text}](${mark.href})`; break;
            }
          }
        }
        return text;
      }
      case 'hard_break': return '  \n';
      case 'footnote_ref': return `[^${node.number}]`;
      case 'inline_latex': return `$${node.text}$`;
    }
  }).join('');
}

function blockToMarkdown(node: BlockNode, indent = ''): string {
  switch (node.type) {
    case 'doc':
      return node.children.map(c => blockToMarkdown(c, indent)).join('\n\n');
    case 'paragraph':
      return indent + inlineToMarkdown(node.children);
    case 'heading':
      return '#'.repeat(node.level) + ' ' + inlineToMarkdown(node.children);
    case 'blockquote':
      return node.children.map(c => '> ' + blockToMarkdown(c)).join('\n');
    case 'bullet_list':
      return node.children.map(c => blockToMarkdown(c, '- ')).join('\n');
    case 'ordered_list':
      return node.children.map((c, i) => blockToMarkdown(c, `${node.start + i}. `)).join('\n');
    case 'list_item':
      return node.children.map((c, i) => (i === 0 ? indent : '  ') + blockToMarkdown(c)).join('\n');
    case 'code_block':
      return '```' + (node.language || '') + '\n' + node.text + '\n```';
    case 'horizontal_rule':
      return '---';
    case 'pullquote':
      return '> ' + node.children.map(c => blockToMarkdown(c)).join('\n> ');
    case 'callout':
      return '> **Note:** ' + node.children.map(c => blockToMarkdown(c)).join('\n> ');
    case 'paywall':
      return '---\n\n*The rest of this post is for paid subscribers.*\n\n---';
    case 'subscribe':
      return '';
    case 'button':
      return `[${node.text}](${node.url})`;
    case 'share_button':
      return '';
    case 'image':
      return `![${node.alt || ''}](${node.src})` +
        (node.caption ? '\n*' + inlineToMarkdown(node.caption) + '*' : '');
    case 'gallery':
      return node.images.map(img => `![${img.alt || ''}](${img.src})`).join('\n\n');
    case 'youtube':
      return `[![YouTube](https://img.youtube.com/vi/${node.videoId}/0.jpg)](https://www.youtube.com/watch?v=${node.videoId})`;
    case 'tweet':
      return `[Tweet](${node.url})`;
    case 'bluesky':
      return `[Bluesky post](${node.url})`;
    case 'spotify':
      return `[Spotify](${node.url})`;
    case 'vimeo':
      return `[Vimeo](https://vimeo.com/${node.videoId})`;
    case 'embed_post':
      return `[Embedded post](${node.url})`;
    case 'embed_pub':
      return `[Embedded publication](${node.url})`;
    case 'footnote':
      return `[^${node.number}]: ` + node.children.map(c => blockToMarkdown(c)).join('\n  ');
    case 'latex_block':
      return '$$\n' + node.text + '\n$$';
    case 'generic_embed':
      return `<!-- ${node.name} embed -->`;
  }
}

function exportToMarkdown(doc: SubDocument): string {
  const parts: string[] = [];
  if (doc.frontmatter) {
    const entries = Object.entries(doc.frontmatter).filter(([, v]) => v !== undefined);
    if (entries.length > 0) {
      parts.push('---');
      for (const [key, value] of entries) {
        parts.push(`${key}: ${value}`);
      }
      parts.push('---');
      parts.push('');
    }
  }
  parts.push(blockToMarkdown(doc.body));
  return parts.join('\n') + '\n';
}

// --- Tests ---

describe('exportToMarkdown — headings', () => {
  it('converts h1', () => {
    const doc = parse('# Hello\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('# Hello'));
  });

  it('converts h2', () => {
    const doc = parse('## World\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('## World'));
  });
});

describe('exportToMarkdown — inline marks', () => {
  it('converts bold', () => {
    const doc = parse('Some **bold** text\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('**bold**'));
  });

  it('converts italic', () => {
    const doc = parse('Some *italic* text\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('*italic*'));
  });

  it('converts inline code', () => {
    const doc = parse('Use `code` here\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('`code`'));
  });

  it('converts links', () => {
    const doc = parse('A [link](https://example.com) here\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('[link](https://example.com)'));
  });

  it('converts strikethrough', () => {
    const doc = parse('Some ~~deleted~~ text\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('~~deleted~~'));
  });
});

describe('exportToMarkdown — blocks', () => {
  it('converts paragraphs', () => {
    const doc = parse('Hello world\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('Hello world'));
  });

  it('converts blockquotes', () => {
    const doc = parse('> Quoted text\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('> Quoted text'));
  });

  it('converts bullet lists', () => {
    const doc = parse('- One\n- Two\n- Three\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('- '));
    assert.ok(md.includes('One'));
  });

  it('converts ordered lists', () => {
    const doc = parse('1. First\n2. Second\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('1.'));
    assert.ok(md.includes('First'));
  });

  it('converts code blocks', () => {
    const doc = parse('```python\nprint("hi")\n```\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('```python'));
    assert.ok(md.includes('print("hi")'));
  });

  it('converts horizontal rules', () => {
    const doc = parse('---\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('---'));
  });
});

describe('exportToMarkdown — @-blocks to markdown', () => {
  it('converts @paywall to text separator', () => {
    const doc = parse('@paywall\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('paid subscribers'));
  });

  it('converts @youtube to linked thumbnail', () => {
    const doc = parse('@youtube(videoId=abc123)\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('youtube.com/watch?v=abc123'));
    assert.ok(md.includes('img.youtube.com'));
  });

  it('converts @tweet to link', () => {
    const doc = parse('@tweet(url=https://twitter.com/user/status/123)\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('[Tweet]'));
    assert.ok(md.includes('twitter.com'));
  });

  it('converts @button to markdown link', () => {
    const doc = parse('@button(url=https://example.com, text=Click Me)\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('[Click Me](https://example.com)'));
  });

  it('converts @pullquote to blockquote', () => {
    const doc = parse('@pullquote\nA great quote\n@end\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('>'));
    assert.ok(md.includes('great quote'));
  });

  it('converts @callout to note blockquote', () => {
    const doc = parse('@callout\nImportant info\n@end\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('**Note:**'));
    assert.ok(md.includes('Important info'));
  });

  it('converts @spotify to link', () => {
    const doc = parse('@spotify(url=https://open.spotify.com/track/123)\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('[Spotify]'));
  });

  it('converts @bluesky to link', () => {
    const doc = parse('@bluesky(url=https://bsky.app/post/123)\n');
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('[Bluesky post]'));
  });
});

describe('exportToMarkdown — frontmatter', () => {
  it('includes frontmatter in output', () => {
    const doc = parse(`---
title: My Post
subtitle: A great post
---
Content here
`);
    const md = exportToMarkdown(doc);
    assert.ok(md.includes('---'));
    assert.ok(md.includes('title: My Post'));
    assert.ok(md.includes('Content here'));
  });

  it('skips frontmatter when none present', () => {
    const doc = parse('Just content\n');
    const md = exportToMarkdown(doc);
    assert.ok(!md.startsWith('---'));
    assert.ok(md.includes('Just content'));
  });
});
