# SubstackDown DSL Design

## Guiding Principles

1. **Markdown-first**: Standard markdown should Just Work for standard blocks
2. **Explicit extensions**: Substack-specific features use `@block` / `@inline` syntax
3. **Round-trip fidelity**: `.sub` -> PM JSON -> `.sub` must be lossless
4. **Readable source**: A .sub file should be pleasant to read/write in any editor

## Syntax

### Standard Markdown (pass-through)

```markdown
# Heading 1
## Heading 2
### Heading 3

Regular paragraph with **bold**, *italic*, `code`, ~~strikethrough~~,
[links](https://example.com), and ~subscript~ text.

> Blockquote with
> multiple lines

- Bullet list
- Another item
  - Nested item

1. Ordered list
2. Another item

---

```python
def hello():
    print("world")
```
```

### Substack Extensions (@-syntax)

```markdown
@pullquote
This is a pull quote that stands out from the rest of the text.
@end

@pullquote(align=center, color=#ff0000)
Attributed pull quote.
@end

@callout
This is a callout/info box.
@end

@paywall

@subscribe
Subscribe to get full access
@end

@button(url=https://example.com, text=Click Me)

@share

@footnote(1)
This is the footnote content for footnote 1.
@end

Inline text with a footnote reference.^[1]

@image(src=https://example.com/img.png, alt=Description, width=800)
Optional caption text here
@end

@gallery
![Alt 1](url1)
![Alt 2](url2)
![Alt 3](url3)
@end

@youtube(videoId=dQw4w9WgXcQ)
@youtube(videoId=dQw4w9WgXcQ, startTime=30)

@tweet(url=https://twitter.com/user/status/123)

@bluesky(url=https://bsky.app/...)

@spotify(url=https://open.spotify.com/track/...)

@embed-post(url=https://example.substack.com/p/post-slug)

@embed-pub(url=https://example.substack.com)

@latex
E = mc^2
@end

Inline math: @latex(E = mc^2)
```

### Frontmatter

```yaml
---
title: My Post Title
subtitle: A subtitle
slug: my-post-title
audience: everyone | paid
section: section-name
---
```

## Parser Architecture

```
.sub file
  -> Lexer (line-by-line tokenization)
  -> Parser (token stream -> AST)
  -> Emitter (AST -> ProseMirror JSON)

ProseMirror JSON / HTML
  -> Decompiler (PM JSON -> AST)
  -> Renderer (AST -> .sub text)
```

### AST Node Types

```typescript
type SubNode =
  | { type: 'doc'; children: SubNode[] }
  | { type: 'paragraph'; children: SubInline[] }
  | { type: 'heading'; level: 1|2|3|4|5|6; children: SubInline[] }
  | { type: 'blockquote'; children: SubNode[] }
  | { type: 'bullet_list'; children: SubNode[] }
  | { type: 'ordered_list'; start: number; children: SubNode[] }
  | { type: 'list_item'; children: SubNode[] }
  | { type: 'code_block'; language: string; text: string }
  | { type: 'horizontal_rule' }
  | { type: 'pullquote'; attrs: Record<string, string>; children: SubNode[] }
  | { type: 'callout'; children: SubNode[] }
  | { type: 'paywall' }
  | { type: 'subscribe'; text?: string; children: SubInline[] }
  | { type: 'button'; url: string; text: string }
  | { type: 'image'; attrs: ImageAttrs; caption?: SubInline[] }
  | { type: 'gallery'; images: ImageAttrs[] }
  | { type: 'youtube'; videoId: string; startTime?: number; endTime?: number }
  | { type: 'tweet'; url: string }
  | { type: 'embed_post'; url: string }
  | { type: 'footnote'; number: number; children: SubNode[] }
  // ... other embeds
  ;

type SubInline =
  | { type: 'text'; text: string; marks: Mark[] }
  | { type: 'hard_break' }
  | { type: 'footnote_ref'; number: number }
  | { type: 'inline_latex'; text: string }
  ;

type Mark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'code' }
  | { type: 'strike' }
  | { type: 'subscript' }
  | { type: 'superscript' }
  | { type: 'link'; href: string }
  ;
```

## Implementation Plan

1. **Parser**: Hand-rolled line-by-line parser (not a markdown library — we need precise control)
   - Pass 1: Block structure (headings, lists, code fences, @blocks)
   - Pass 2: Inline parsing (bold, italic, links, footnote refs, @inline)

2. **PM Emitter**: Walk AST, emit ProseMirror JSON in API format (snake_case)

3. **Decompiler**: Parse PM JSON -> AST -> render as .sub text

4. **CLI**: Simple commander.js app
   - `substackdown compile foo.sub` — outputs PM JSON
   - `substackdown decompile foo.json` — outputs .sub
   - `substackdown push foo.sub` — compile + PUT to drafts API
   - `substackdown pull <post-id>` — GET from drafts API + decompile
