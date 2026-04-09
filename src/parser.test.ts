import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parse, parseInline } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';

// ============================================================
// INLINE PARSING
// ============================================================

describe('parseInline — basic marks', () => {
  it('parses plain text', () => {
    const nodes = parseInline('hello world');
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'text');
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'hello world');
  });

  it('parses bold', () => {
    const nodes = parseInline('a **bold** b');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'bold');
      assert.deepEqual(nodes[1].marks, [{ type: 'bold' }]);
    }
  });

  it('parses italic', () => {
    const nodes = parseInline('a *italic* b');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'italic');
      assert.deepEqual(nodes[1].marks, [{ type: 'italic' }]);
    }
  });

  it('parses bold+italic combined', () => {
    const nodes = parseInline('a ***both*** b');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'both');
      assert.deepEqual(nodes[1].marks, [{ type: 'bold' }, { type: 'italic' }]);
    }
  });

  it('parses inline code', () => {
    const nodes = parseInline('use `foo()` here');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'foo()');
      assert.deepEqual(nodes[1].marks, [{ type: 'code' }]);
    }
  });

  it('parses strikethrough', () => {
    const nodes = parseInline('a ~~deleted~~ b');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'deleted');
      assert.deepEqual(nodes[1].marks, [{ type: 'strike' }]);
    }
  });

  it('parses subscript', () => {
    const nodes = parseInline('H~2~O');
    const sub = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'subscript'));
    assert.ok(sub);
    if (sub?.type === 'text') assert.equal(sub.text, '2');
  });

  it('parses superscript with ^text^', () => {
    const nodes = parseInline('x^2^ + 1');
    const sup = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'superscript'));
    assert.ok(sup);
    if (sup?.type === 'text') assert.equal(sup.text, '2');
  });

  it('parses links', () => {
    const nodes = parseInline('click [here](https://example.com) now');
    assert.equal(nodes.length, 3);
    if (nodes[1].type === 'text') {
      assert.equal(nodes[1].text, 'here');
      assert.deepEqual(nodes[1].marks, [{ type: 'link', href: 'https://example.com' }]);
    }
  });

  it('parses footnote refs', () => {
    const nodes = parseInline('text^[1] more');
    const fnRef = nodes.find(n => n.type === 'footnote_ref');
    assert.ok(fnRef);
    if (fnRef.type === 'footnote_ref') assert.equal(fnRef.number, 1);
  });

  it('parses inline latex', () => {
    const nodes = parseInline('the formula @latex(E = mc^2) is famous');
    const latex = nodes.find(n => n.type === 'inline_latex');
    assert.ok(latex);
    if (latex.type === 'inline_latex') assert.equal(latex.text, 'E = mc^2');
  });

  it('parses hard break with <br>', () => {
    const nodes = parseInline('line one<br>line two');
    assert.equal(nodes.length, 3);
    assert.equal(nodes[1].type, 'hard_break');
  });
});

describe('parseInline — escape characters', () => {
  it('escapes asterisks: \\*', () => {
    const nodes = parseInline('a \\* b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a * b');
  });

  it('escapes backtick: \\`', () => {
    const nodes = parseInline('a \\` b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a ` b');
  });

  it('escapes tilde: \\~', () => {
    const nodes = parseInline('a \\~ b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a ~ b');
  });

  it('escapes bracket: \\[', () => {
    const nodes = parseInline('a \\[ b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a [ b');
  });

  it('escapes at: \\@', () => {
    const nodes = parseInline('email\\@example.com');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'email@example.com');
  });

  it('escapes backslash: \\\\', () => {
    const nodes = parseInline('a \\\\ b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a \\ b');
  });

  it('escapes caret: \\^', () => {
    const nodes = parseInline('a \\^ b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'a ^ b');
  });

  it('preserves non-escapable backslash sequences', () => {
    const nodes = parseInline('a \\z b');
    assert.equal(nodes.length, 1);
    // \z is not an escape sequence — both chars should appear
    if (nodes[0].type === 'text') assert.ok(nodes[0].text.includes('\\z'));
  });
});

describe('parseInline — mark edge cases', () => {
  it('single * does not trigger italic (no closing)', () => {
    const nodes = parseInline('a * b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') {
      assert.equal(nodes[0].text, 'a * b');
      assert.ok(!nodes[0].marks || nodes[0].marks.length === 0);
    }
  });

  it('single ~ does not trigger subscript (no closing)', () => {
    const nodes = parseInline('a ~ b');
    assert.equal(nodes.length, 1);
    if (nodes[0].type === 'text') {
      assert.ok(!nodes[0].marks || nodes[0].marks.length === 0);
    }
  });

  it('rejects bold with space after opening: ** text**', () => {
    const nodes = parseInline('a ** text** b');
    // Should NOT parse as bold
    const bold = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'bold'));
    assert.ok(!bold);
  });

  it('rejects italic with space before closing: *text *', () => {
    const nodes = parseInline('a *text * b');
    const italic = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'italic'));
    assert.ok(!italic);
  });

  it('parses italic inside bold: **some *italic* here**', () => {
    const nodes = parseInline('**some *italic* here**');
    // Should have bold text, bold+italic text, bold text
    const italicBold = nodes.find(n =>
      n.type === 'text' && n.marks?.some(m => m.type === 'italic') && n.marks?.some(m => m.type === 'bold')
    );
    assert.ok(italicBold);
    if (italicBold?.type === 'text') assert.equal(italicBold.text, 'italic');
  });

  it('parses bold+italic combined syntax: ***both***', () => {
    const nodes = parseInline('before ***both*** after');
    const boldItalic = nodes.find(n =>
      n.type === 'text' && n.marks?.some(m => m.type === 'bold') && n.marks?.some(m => m.type === 'italic')
    );
    assert.ok(boldItalic);
    if (boldItalic?.type === 'text') assert.equal(boldItalic.text, 'both');
  });

  it('parses bold text inside a link', () => {
    const nodes = parseInline('[**bold link**](https://example.com)');
    assert.ok(nodes.length >= 1);
    const n = nodes[0];
    if (n.type === 'text') {
      assert.equal(n.text, 'bold link');
      assert.ok(n.marks?.some(m => m.type === 'bold'));
      assert.ok(n.marks?.some(m => m.type === 'link'));
    }
  });

  it('parses multiple marks in sequence', () => {
    const nodes = parseInline('**bold** and *italic* and `code`');
    const bold = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'bold'));
    const italic = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'italic'));
    const code = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'code'));
    assert.ok(bold);
    assert.ok(italic);
    assert.ok(code);
  });

  it('handles adjacent marks with space separator', () => {
    const nodes = parseInline('**bold** *italic*');
    const bold = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'bold'));
    const italic = nodes.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'italic'));
    assert.ok(bold);
    assert.ok(italic);
  });

  it('handles empty bold (no content) gracefully', () => {
    // **** should not crash — treated as literal text
    const nodes = parseInline('a **** b');
    assert.ok(nodes.length > 0);
  });
});

// ============================================================
// BLOCK PARSING
// ============================================================

describe('parse blocks — headings', () => {
  it('parses h1', () => {
    const doc = parse('# Hello');
    assert.equal(doc.body.children[0].type, 'heading');
    if (doc.body.children[0].type === 'heading') {
      assert.equal(doc.body.children[0].level, 1);
    }
  });

  it('parses h2–h6', () => {
    for (let level = 2; level <= 6; level++) {
      const doc = parse('#'.repeat(level) + ' Test');
      assert.equal(doc.body.children[0].type, 'heading');
      if (doc.body.children[0].type === 'heading') {
        assert.equal(doc.body.children[0].level, level);
      }
    }
  });

  it('parses heading with inline marks', () => {
    const doc = parse('## A **bold** heading');
    if (doc.body.children[0].type === 'heading') {
      assert.ok(doc.body.children[0].children.length > 1);
    }
  });
});

describe('parse blocks — code blocks', () => {
  it('parses code block with language', () => {
    const doc = parse('```python\nprint("hi")\n```');
    assert.equal(doc.body.children[0].type, 'code_block');
    if (doc.body.children[0].type === 'code_block') {
      assert.equal(doc.body.children[0].language, 'python');
      assert.equal(doc.body.children[0].text, 'print("hi")');
    }
  });

  it('parses code block without language', () => {
    const doc = parse('```\nsome code\n```');
    if (doc.body.children[0].type === 'code_block') {
      assert.equal(doc.body.children[0].language, 'plaintext');
    }
  });

  it('preserves empty lines in code blocks', () => {
    const doc = parse('```js\na\n\nb\n```');
    if (doc.body.children[0].type === 'code_block') {
      assert.equal(doc.body.children[0].text, 'a\n\nb');
    }
  });
});

describe('parse blocks — blockquotes', () => {
  it('parses single-line blockquote', () => {
    const doc = parse('> quoted');
    assert.equal(doc.body.children[0].type, 'blockquote');
  });

  it('parses multi-line blockquote', () => {
    const doc = parse('> line 1\n> line 2');
    assert.equal(doc.body.children[0].type, 'blockquote');
  });

  it('parses empty blockquote line', () => {
    const doc = parse('> line 1\n>\n> line 2');
    assert.equal(doc.body.children[0].type, 'blockquote');
    if (doc.body.children[0].type === 'blockquote') {
      assert.equal(doc.body.children[0].children.length, 2);
    }
  });
});

describe('parse blocks — lists', () => {
  it('parses bullet list', () => {
    const doc = parse('- one\n- two\n- three');
    assert.equal(doc.body.children[0].type, 'bullet_list');
    if (doc.body.children[0].type === 'bullet_list') {
      assert.equal(doc.body.children[0].children.length, 3);
    }
  });

  it('parses ordered list', () => {
    const doc = parse('1. one\n2. two');
    assert.equal(doc.body.children[0].type, 'ordered_list');
    if (doc.body.children[0].type === 'ordered_list') {
      assert.equal(doc.body.children[0].children.length, 2);
    }
  });

  it('preserves ordered list start number', () => {
    const doc = parse('3. three\n4. four');
    if (doc.body.children[0].type === 'ordered_list') {
      assert.equal(doc.body.children[0].start, 3);
    }
  });

  it('parses bullet list with * marker', () => {
    const doc = parse('* one\n* two');
    assert.equal(doc.body.children[0].type, 'bullet_list');
    if (doc.body.children[0].type === 'bullet_list') {
      assert.equal(doc.body.children[0].children.length, 2);
    }
  });

  it('parses nested bullet list', () => {
    const doc = parse('- parent\n  - child\n  - child2\n- sibling');
    assert.equal(doc.body.children[0].type, 'bullet_list');
    if (doc.body.children[0].type === 'bullet_list') {
      const firstItem = doc.body.children[0].children[0];
      if (firstItem.type === 'list_item') {
        // The first item should contain a paragraph and a nested list
        assert.ok(firstItem.children.length >= 2);
        const nestedList = firstItem.children.find(c => c.type === 'bullet_list');
        assert.ok(nestedList);
      }
    }
  });

  it('parses list with continuation lines', () => {
    const doc = parse('- first item\n  continued here\n- second item');
    if (doc.body.children[0].type === 'bullet_list') {
      assert.equal(doc.body.children[0].children.length, 2);
    }
  });
});

describe('parse blocks — horizontal rules', () => {
  it('parses --- as horizontal rule', () => {
    const doc = parse('---');
    assert.equal(doc.body.children[0].type, 'horizontal_rule');
  });

  it('parses *** as horizontal rule', () => {
    const doc = parse('***');
    assert.equal(doc.body.children[0].type, 'horizontal_rule');
  });

  it('parses ___ as horizontal rule', () => {
    const doc = parse('___');
    assert.equal(doc.body.children[0].type, 'horizontal_rule');
  });
});

describe('parse blocks — paragraphs', () => {
  it('parses simple paragraph', () => {
    const doc = parse('Hello world');
    assert.equal(doc.body.children[0].type, 'paragraph');
  });

  it('joins continuation lines into one paragraph', () => {
    const doc = parse('line one\nline two');
    assert.equal(doc.body.children.length, 1);
    assert.equal(doc.body.children[0].type, 'paragraph');
  });

  it('separates paragraphs on blank line', () => {
    const doc = parse('para one\n\npara two');
    assert.equal(doc.body.children.length, 2);
  });
});

describe('parse blocks — frontmatter', () => {
  it('parses standard frontmatter', () => {
    const doc = parse('---\ntitle: Hello\naudience: paid\n---\n\n# Post');
    assert.ok(doc.frontmatter);
    assert.equal(doc.frontmatter!.title, 'Hello');
    assert.equal(doc.frontmatter!.audience, 'paid');
  });

  it('handles empty frontmatter values', () => {
    const doc = parse('---\ntitle: \n---\n\nContent');
    assert.ok(doc.frontmatter);
    assert.equal(doc.frontmatter!.title, '');
  });

  it('rejects non-frontmatter ---', () => {
    // If lines between --- are not key: value, skip frontmatter
    const doc = parse('---\nnot a key value\n---');
    assert.ok(!doc.frontmatter);
  });

  it('parses frontmatter with extended keys', () => {
    const doc = parse('---\ntitle: My Post\npost_id: 123\nsend_email: true\nschedule: 2026-03-01T14:00:00Z\n---');
    assert.ok(doc.frontmatter);
    assert.equal(doc.frontmatter!.post_id, '123');
    assert.equal(doc.frontmatter!.send_email, 'true');
    assert.equal(doc.frontmatter!.schedule, '2026-03-01T14:00:00Z');
  });
});

// ============================================================
// @-BLOCKS
// ============================================================

describe('@-blocks — self-closing', () => {
  it('parses @paywall', () => {
    const doc = parse('@paywall');
    assert.equal(doc.body.children[0].type, 'paywall');
  });

  it('parses @button', () => {
    const doc = parse('@button(url=https://example.com, text=Click)');
    assert.equal(doc.body.children[0].type, 'button');
    if (doc.body.children[0].type === 'button') {
      assert.equal(doc.body.children[0].url, 'https://example.com');
      assert.equal(doc.body.children[0].text, 'Click');
    }
  });

  it('parses @youtube', () => {
    const doc = parse('@youtube(videoId=abc123)');
    assert.equal(doc.body.children[0].type, 'youtube');
    if (doc.body.children[0].type === 'youtube') {
      assert.equal(doc.body.children[0].videoId, 'abc123');
    }
  });

  it('parses @youtube with startTime', () => {
    const doc = parse('@youtube(videoId=abc123, startTime=30)');
    if (doc.body.children[0].type === 'youtube') {
      assert.equal(doc.body.children[0].startTime, 30);
    }
  });

  it('parses @tweet', () => {
    const doc = parse('@tweet(url=https://twitter.com/user/status/123)');
    assert.equal(doc.body.children[0].type, 'tweet');
  });

  it('parses @bluesky', () => {
    const doc = parse('@bluesky(url=https://bsky.app/profile/user/post/123)');
    assert.equal(doc.body.children[0].type, 'bluesky');
  });

  it('parses @spotify', () => {
    const doc = parse('@spotify(url=https://open.spotify.com/track/123)');
    assert.equal(doc.body.children[0].type, 'spotify');
  });

  it('parses @vimeo', () => {
    const doc = parse('@vimeo(videoId=12345)');
    assert.equal(doc.body.children[0].type, 'vimeo');
  });

  it('parses @embed-post', () => {
    const doc = parse('@embed-post(url=https://pub.substack.com/p/post)');
    assert.equal(doc.body.children[0].type, 'embed_post');
  });

  it('parses @embed-pub', () => {
    const doc = parse('@embed-pub(url=https://pub.substack.com)');
    assert.equal(doc.body.children[0].type, 'embed_pub');
  });

  it('parses @share', () => {
    const doc = parse('@share');
    assert.equal(doc.body.children[0].type, 'share_button');
  });
});

describe('@-blocks — content blocks', () => {
  it('parses @pullquote', () => {
    const doc = parse('@pullquote\nSome text\n@end');
    assert.equal(doc.body.children[0].type, 'pullquote');
  });

  it('parses @pullquote with attrs', () => {
    const doc = parse('@pullquote(align=center, color=#ff0000)\nQuoted\n@end');
    const pq = doc.body.children[0];
    assert.equal(pq.type, 'pullquote');
    if (pq.type === 'pullquote') {
      assert.equal(pq.attrs.align, 'center');
      assert.equal(pq.attrs.color, '#ff0000');
    }
  });

  it('parses @callout', () => {
    const doc = parse('@callout\nImportant info\n@end');
    assert.equal(doc.body.children[0].type, 'callout');
  });

  it('parses @callout with inline marks', () => {
    const doc = parse('@callout\nSome *important* info\n@end');
    if (doc.body.children[0].type === 'callout') {
      const para = doc.body.children[0].children[0];
      if (para.type === 'paragraph') {
        const italic = para.children.find(n => n.type === 'text' && n.marks?.some(m => m.type === 'italic'));
        assert.ok(italic);
      }
    }
  });

  it('parses @subscribe', () => {
    const doc = parse('@subscribe\nGet access\n@end');
    assert.equal(doc.body.children[0].type, 'subscribe');
  });

  it('parses @image with caption', () => {
    const doc = parse('@image(src=https://example.com/img.png, alt=Photo)\nCaption text\n@end');
    const img = doc.body.children[0];
    assert.equal(img.type, 'image');
    if (img.type === 'image') {
      assert.equal(img.src, 'https://example.com/img.png');
      assert.equal(img.alt, 'Photo');
      assert.ok(img.caption);
    }
  });

  it('parses @image without caption', () => {
    const doc = parse('@image(src=https://example.com/img.png)\n@end');
    if (doc.body.children[0].type === 'image') {
      assert.ok(!doc.body.children[0].caption);
    }
  });

  it('parses @footnote', () => {
    const doc = parse('@footnote(1)\nFootnote content.\n@end');
    assert.equal(doc.body.children[0].type, 'footnote');
    if (doc.body.children[0].type === 'footnote') {
      assert.equal(doc.body.children[0].number, 1);
    }
  });

  it('parses @gallery', () => {
    const doc = parse('@gallery\n![Alt 1](https://img1.jpg)\n![Alt 2](https://img2.jpg)\n@end');
    assert.equal(doc.body.children[0].type, 'gallery');
    if (doc.body.children[0].type === 'gallery') {
      assert.equal(doc.body.children[0].images.length, 2);
    }
  });

  it('parses @latex block', () => {
    const doc = parse('@latex\nE = mc^2\n@end');
    assert.equal(doc.body.children[0].type, 'latex_block');
    if (doc.body.children[0].type === 'latex_block') {
      assert.equal(doc.body.children[0].text, 'E = mc^2');
    }
  });

  it('parses unknown @-block as generic_embed', () => {
    const doc = parse('@custom-widget(foo=bar)\nsome content\n@end');
    assert.equal(doc.body.children[0].type, 'generic_embed');
    if (doc.body.children[0].type === 'generic_embed') {
      assert.equal(doc.body.children[0].name, 'custom-widget');
    }
  });
});

// ============================================================
// SOURCE LINE TRACKING
// ============================================================

describe('source line tracking', () => {
  it('tracks source lines for headings', () => {
    const doc = parse('# First\n\n## Second');
    const h1 = doc.body.children[0];
    const h2 = doc.body.children[1];
    if (h1.type === 'heading') assert.equal(h1.sourceLine, 1);
    if (h2.type === 'heading') assert.equal(h2.sourceLine, 3);
  });

  it('tracks source lines after frontmatter', () => {
    const doc = parse('---\ntitle: Test\n---\n\n# Hello');
    const heading = doc.body.children[0];
    if (heading.type === 'heading') assert.equal(heading.sourceLine, 5);
  });

  it('tracks source lines for code blocks', () => {
    const doc = parse('```js\ncode\n```');
    if (doc.body.children[0].type === 'code_block') {
      assert.equal(doc.body.children[0].sourceLine, 1);
    }
  });

  it('tracks source lines for @-blocks', () => {
    const doc = parse('Hello\n\n@paywall\n\nMore text');
    const paywall = doc.body.children[1];
    if (paywall.type === 'paywall') assert.equal(paywall.sourceLine, 3);
  });
});

// ============================================================
// ROUND-TRIP FIDELITY
// ============================================================

describe('round-trip', () => {
  const cases = [
    'Hello world',
    '# Heading 1',
    '## Heading 2',
    '### Heading 3',
    'Text with **bold** and *italic*',
    'Text with ***bold italic***',
    'A [link](https://example.com) here',
    '> Blockquote',
    '- One\n- Two\n- Three',
    '1. One\n2. Two\n3. Three',
    '---',
    '```python\nprint("hi")\n```',
    '@pullquote\nQuoted text\n@end',
    '@paywall',
    '@youtube(videoId=abc123)',
    '@callout\nInfo\n@end',
    '@button(url=https://example.com, text=Click)',
    '@share',
    '@tweet(url=https://twitter.com/user/status/123)',
    '@bluesky(url=https://bsky.app/post/123)',
    '@spotify(url=https://open.spotify.com/track/123)',
    'Text with `code` inline',
    'Text with ~~strikethrough~~',
  ];

  for (const input of cases) {
    it(`round-trips: ${input.slice(0, 50)}...`, () => {
      const doc = parse(input);
      const json = emit(doc.body);
      const doc2 = decompile(json);
      const output = render(doc2).trim();
      assert.equal(output, input);
    });
  }
});

describe('round-trip — hard breaks', () => {
  it('round-trips <br> hard break', () => {
    const input = 'line one<br>line two';
    const doc = parse(input);
    const json = emit(doc.body);
    const doc2 = decompile(json);
    const output = render(doc2).trim();
    assert.equal(output, input);
  });
});

describe('round-trip — superscript', () => {
  it('round-trips ^text^ superscript', () => {
    const input = 'x^2^ + y^3^';
    const doc = parse(input);
    // Verify the parser produces superscript marks
    if (doc.body.children[0].type === 'paragraph') {
      const sup = doc.body.children[0].children.find(
        n => n.type === 'text' && n.marks?.some(m => m.type === 'superscript')
      );
      assert.ok(sup);
    }
    const json = emit(doc.body);
    const doc2 = decompile(json);
    const output = render(doc2).trim();
    assert.equal(output, input);
  });
});

describe('round-trip — complex documents', () => {
  it('round-trips a full document with frontmatter', () => {
    const input = `---
title: Test Post
subtitle: A test
audience: everyone
---

# Welcome

This is **bold** and *italic*.

- Item one
- Item two

@paywall

After paywall.`;
    const doc = parse(input);
    const json = emit(doc.body);
    const doc2 = decompile(json);
    doc2.frontmatter = doc.frontmatter;
    const output = render(doc2).trim();
    assert.equal(output, input);
  });
});

// ============================================================
// INTEGRATION: real Substack draft body
// ============================================================

describe('integration — draft-body.json', () => {
  it('decompiles and recompiles real draft body without crash', async () => {
    let draftBody: string;
    try {
      const { readFileSync } = await import('fs');
      draftBody = readFileSync(new URL('../../test/draft-body.json', import.meta.url), 'utf-8');
    } catch {
      // Skip if file not found
      return;
    }
    const pmJson = JSON.parse(draftBody);
    const doc = decompile(pmJson);
    const sub = render(doc);
    // Should produce non-empty .sub content
    assert.ok(sub.length > 0);
    // Re-parse should not throw
    const doc2 = parse(sub);
    assert.ok(doc2.body.children.length > 0);
  });
});
