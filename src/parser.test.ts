import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parse, parseInline } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';

describe('parseInline', () => {
  it('parses plain text', () => {
    const nodes = parseInline('hello world');
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'text');
    if (nodes[0].type === 'text') assert.equal(nodes[0].text, 'hello world');
  });

  it('parses bold', () => {
    const nodes = parseInline('a **bold** b');
    assert.equal(nodes.length, 3);
    assert.equal(nodes[1].type, 'text');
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
});

describe('parse blocks', () => {
  it('parses headings', () => {
    const doc = parse('# Hello\n## World');
    assert.equal(doc.body.children.length, 2);
    assert.equal(doc.body.children[0].type, 'heading');
    if (doc.body.children[0].type === 'heading') {
      assert.equal(doc.body.children[0].level, 1);
    }
  });

  it('parses code blocks', () => {
    const doc = parse('```python\nprint("hi")\n```');
    assert.equal(doc.body.children.length, 1);
    assert.equal(doc.body.children[0].type, 'code_block');
    if (doc.body.children[0].type === 'code_block') {
      assert.equal(doc.body.children[0].language, 'python');
      assert.equal(doc.body.children[0].text, 'print("hi")');
    }
  });

  it('parses blockquotes', () => {
    const doc = parse('> quoted\n> text');
    assert.equal(doc.body.children.length, 1);
    assert.equal(doc.body.children[0].type, 'blockquote');
  });

  it('parses bullet lists', () => {
    const doc = parse('- one\n- two\n- three');
    assert.equal(doc.body.children.length, 1);
    assert.equal(doc.body.children[0].type, 'bullet_list');
    if (doc.body.children[0].type === 'bullet_list') {
      assert.equal(doc.body.children[0].children.length, 3);
    }
  });

  it('parses ordered lists', () => {
    const doc = parse('1. one\n2. two');
    assert.equal(doc.body.children.length, 1);
    assert.equal(doc.body.children[0].type, 'ordered_list');
  });

  it('parses horizontal rules', () => {
    const doc = parse('---');
    assert.equal(doc.body.children[0].type, 'horizontal_rule');
  });

  it('parses frontmatter', () => {
    const doc = parse('---\ntitle: Hello\naudience: paid\n---\n\n# Post');
    assert.ok(doc.frontmatter);
    assert.equal(doc.frontmatter!.title, 'Hello');
    assert.equal(doc.frontmatter!.audience, 'paid');
  });
});

describe('@-blocks', () => {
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

  it('parses @paywall', () => {
    const doc = parse('@paywall');
    assert.equal(doc.body.children[0].type, 'paywall');
  });

  it('parses @youtube', () => {
    const doc = parse('@youtube(videoId=abc123)');
    assert.equal(doc.body.children[0].type, 'youtube');
    if (doc.body.children[0].type === 'youtube') {
      assert.equal(doc.body.children[0].videoId, 'abc123');
    }
  });

  it('parses @tweet', () => {
    const doc = parse('@tweet(url=https://twitter.com/user/status/123)');
    assert.equal(doc.body.children[0].type, 'tweet');
  });

  it('parses @callout', () => {
    const doc = parse('@callout\nImportant info\n@end');
    assert.equal(doc.body.children[0].type, 'callout');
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

  it('parses @footnote', () => {
    const doc = parse('@footnote(1)\nFootnote content.\n@end');
    assert.equal(doc.body.children[0].type, 'footnote');
    if (doc.body.children[0].type === 'footnote') {
      assert.equal(doc.body.children[0].number, 1);
    }
  });
});

describe('round-trip', () => {
  const cases = [
    'Hello world',
    '# Heading 1',
    '## Heading 2',
    'Text with **bold** and *italic*',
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
  ];

  for (const input of cases) {
    it(`round-trips: ${input.slice(0, 40)}...`, () => {
      const doc = parse(input);
      const json = emit(doc.body);
      const doc2 = decompile(json);
      const output = render(doc2).trim();
      assert.equal(output, input);
    });
  }
});
