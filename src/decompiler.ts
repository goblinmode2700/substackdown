/**
 * Decompiler: ProseMirror JSON -> SubstackDown AST -> .sub text
 *
 * Takes ProseMirror JSON (API format) and produces a .sub file.
 */

import type { BlockNode, InlineNode, Mark, SubDocument } from './types.js';

interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

// --- PM JSON -> AST ---

function decompileMark(pm: { type: string; attrs?: Record<string, unknown> }): Mark {
  switch (pm.type) {
    case 'strong': return { type: 'bold' };
    case 'em': return { type: 'italic' };
    case 'code': return { type: 'code' };
    case 'strike': return { type: 'strike' };
    case 'subscript': return { type: 'subscript' };
    case 'superscript': return { type: 'superscript' };
    case 'link': return { type: 'link', href: pm.attrs?.href as string || '' };
    default: return { type: 'bold' }; // fallback
  }
}

function decompileInline(pm: PMNode): InlineNode {
  switch (pm.type) {
    case 'text': {
      const node: InlineNode = { type: 'text', text: pm.text || '' };
      if (pm.marks && pm.marks.length > 0) {
        (node as any).marks = pm.marks.map(decompileMark);
      }
      return node;
    }
    case 'hard_break':
    case 'hardBreak':
      return { type: 'hard_break' };
    case 'footnoteAnchor':
      return { type: 'footnote_ref', number: (pm.attrs?.number as number) || 1 };
    case 'inline_latex':
      return { type: 'inline_latex', text: (pm.attrs?.content as string) || '' };
    default:
      return { type: 'text', text: `[unknown inline: ${pm.type}]` };
  }
}

function decompileInlineContent(content?: PMNode[]): InlineNode[] {
  if (!content) return [];
  return content.map(decompileInline);
}

export function decompileBlock(pm: PMNode): BlockNode {
  switch (pm.type) {
    case 'doc':
      return {
        type: 'doc',
        children: (pm.content || []).map(decompileBlock),
      };

    case 'paragraph':
      return {
        type: 'paragraph',
        children: decompileInlineContent(pm.content),
      };

    case 'heading':
      return {
        type: 'heading',
        level: (pm.attrs?.level as number) || 1,
        children: decompileInlineContent(pm.content),
      };

    case 'blockquote':
      return {
        type: 'blockquote',
        children: (pm.content || []).map(decompileBlock),
      };

    case 'bullet_list':
    case 'bulletList':
      return {
        type: 'bullet_list',
        children: (pm.content || []).map(decompileBlock),
      };

    case 'ordered_list':
    case 'orderedList':
      return {
        type: 'ordered_list',
        start: (pm.attrs?.start as number) || 1,
        children: (pm.content || []).map(decompileBlock),
      };

    case 'list_item':
    case 'listItem':
      return {
        type: 'list_item',
        children: (pm.content || []).map(decompileBlock),
      };

    case 'highlighted_code_block':
    case 'code_block':
    case 'codeBlock': {
      const text = pm.content?.map(n => n.text || '').join('') || '';
      return {
        type: 'code_block',
        language: (pm.attrs?.language as string) || 'plaintext',
        text,
      };
    }

    case 'horizontal_rule':
    case 'horizontalRule':
      return { type: 'horizontal_rule' };

    case 'pullquote':
      return {
        type: 'pullquote',
        attrs: {
          align: pm.attrs?.align as string | undefined,
          color: pm.attrs?.color as string | undefined,
        },
        children: (pm.content || []).map(decompileBlock),
      };

    case 'calloutBlock':
      return {
        type: 'callout',
        children: (pm.content || []).map(decompileBlock),
      };

    case 'paywall':
      return { type: 'paywall' };

    case 'subscribeWidget': {
      const ctaCaption = pm.content?.find(n => n.type === 'ctaCaption');
      return {
        type: 'subscribe',
        children: decompileInlineContent(ctaCaption?.content),
      };
    }

    case 'button':
      return {
        type: 'button',
        url: (pm.attrs?.url as string) || '',
        text: (pm.attrs?.text as string) || '',
        action: pm.attrs?.action as string | undefined,
        class: pm.attrs?.class as string | undefined,
      };

    case 'captionedShareButton':
      return { type: 'share_button', children: [] };

    case 'captionedImage': {
      const img = pm.content?.find(n => n.type === 'image2');
      const caption = pm.content?.find(n => n.type === 'caption');
      return {
        type: 'image',
        src: (img?.attrs?.src as string) || '',
        alt: img?.attrs?.alt as string | undefined,
        width: img?.attrs?.width as number | undefined,
        height: img?.attrs?.height as number | undefined,
        fullscreen: img?.attrs?.fullscreen as boolean | undefined,
        imageSize: img?.attrs?.imageSize as string | undefined,
        caption: caption?.content ? decompileInlineContent(caption.content) : undefined,
      };
    }

    case 'image2':
      return {
        type: 'image',
        src: (pm.attrs?.src as string) || '',
        alt: pm.attrs?.alt as string | undefined,
        width: pm.attrs?.width as number | undefined,
        height: pm.attrs?.height as number | undefined,
      };

    case 'image3':
      return {
        type: 'image',
        src: (pm.attrs?.src as string) || '',
        alt: pm.attrs?.alt as string | undefined,
        width: pm.attrs?.width as number | undefined,
        height: pm.attrs?.height as number | undefined,
      };

    case 'imageGallery': {
      const gallery = (pm.attrs?.gallery as Array<{ src: string; alt?: string }>) || [];
      return {
        type: 'gallery',
        images: gallery.map(g => ({ src: g.src, alt: g.alt })),
      };
    }

    case 'youtube2':
      return {
        type: 'youtube',
        videoId: (pm.attrs?.videoId as string) || '',
        startTime: pm.attrs?.startTime as number | undefined,
        endTime: pm.attrs?.endTime as number | undefined,
      };

    case 'youtube':
      return {
        type: 'youtube',
        videoId: (pm.attrs?.videoId as string) || '',
      };

    case 'twitter2':
    case 'twitter':
      return { type: 'tweet', url: (pm.attrs?.url as string) || '' };

    case 'bluesky':
      return { type: 'bluesky', url: (pm.attrs?.url as string) || '' };

    case 'spotify2':
    case 'spotify':
      return { type: 'spotify', url: (pm.attrs?.url as string) || '' };

    case 'vimeo':
      return { type: 'vimeo', videoId: (pm.attrs?.videoId as string) || '' };

    case 'embeddedPost':
      return { type: 'embed_post', url: (pm.attrs?.url as string) || '' };

    case 'embeddedPublication':
      return { type: 'embed_pub', url: (pm.attrs?.url as string) || '' };

    case 'footnote':
      return {
        type: 'footnote',
        number: (pm.attrs?.number as number) || 1,
        children: (pm.content || []).map(decompileBlock),
      };

    case 'latex_block':
      return { type: 'latex_block', text: (pm.attrs?.content as string) || '' };

    case 'preformatted_text_block': {
      const text = pm.content?.map(n => n.text || '').join('') || '';
      return { type: 'code_block', language: 'text', text };
    }

    default:
      // Unknown node — preserve as generic embed
      return {
        type: 'generic_embed',
        name: pm.type,
        attrs: (pm.attrs as Record<string, string>) || {},
      };
  }
}

// --- AST -> .sub text ---

function renderInline(nodes: InlineNode[]): string {
  return nodes.map(renderInlineNode).join('');
}

function renderInlineNode(node: InlineNode): string {
  switch (node.type) {
    case 'text': {
      let text = node.text;
      if (!node.marks || node.marks.length === 0) return text;

      // Sort marks: link should be outermost
      const marks = [...node.marks].sort((a, b) => {
        if (a.type === 'link') return -1;
        if (b.type === 'link') return 1;
        return 0;
      });

      for (const mark of marks) {
        switch (mark.type) {
          case 'bold': text = `**${text}**`; break;
          case 'italic': text = `*${text}*`; break;
          case 'code': text = `\`${text}\``; break;
          case 'strike': text = `~~${text}~~`; break;
          case 'subscript': text = `~${text}~`; break;
          case 'superscript': text = `^${text}^`; break; // not standard but we parse ^[]
          case 'link': text = `[${text}](${mark.href})`; break;
        }
      }
      return text;
    }
    case 'hard_break':
      return '<br>';
    case 'footnote_ref':
      return `^[${node.number}]`;
    case 'inline_latex':
      return `@latex(${node.text})`;
  }
}

function renderBlock(node: BlockNode, indent: string = ''): string {
  switch (node.type) {
    case 'doc':
      return node.children.map(c => renderBlock(c)).join('\n\n');

    case 'paragraph':
      return indent + renderInline(node.children);

    case 'heading':
      return '#'.repeat(node.level) + ' ' + renderInline(node.children);

    case 'blockquote':
      return node.children
        .map(c => renderBlock(c))
        .join('\n\n')
        .split('\n')
        .map(l => '> ' + l)
        .join('\n');

    case 'bullet_list':
      return node.children.map(c => renderListItem(c, '- ')).join('\n');

    case 'ordered_list': {
      let num = node.start;
      return node.children.map(c => renderListItem(c, `${num++}. `)).join('\n');
    }

    case 'list_item':
      return node.children.map(c => renderBlock(c)).join('\n');

    case 'code_block':
      return '```' + node.language + '\n' + node.text + '\n```';

    case 'horizontal_rule':
      return '---';

    case 'pullquote': {
      const attrs = formatAttrs(node.attrs);
      const inner = node.children.map(c => renderBlock(c)).join('\n\n');
      return `@pullquote${attrs}\n${inner}\n@end`;
    }

    case 'callout': {
      const inner = node.children.map(c => renderBlock(c)).join('\n\n');
      return `@callout\n${inner}\n@end`;
    }

    case 'paywall':
      return '@paywall';

    case 'subscribe': {
      const text = renderInline(node.children);
      return text ? `@subscribe\n${text}\n@end` : '@subscribe\n@end';
    }

    case 'button':
      return `@button(url=${node.url}, text=${node.text})`;

    case 'share_button':
      return '@share';

    case 'image': {
      const attrs: Record<string, string> = { src: node.src };
      if (node.alt) attrs.alt = node.alt;
      if (node.width) attrs.width = String(node.width);
      if (node.height) attrs.height = String(node.height);
      const attrStr = formatAttrs(attrs);
      if (node.caption && node.caption.length > 0) {
        return `@image${attrStr}\n${renderInline(node.caption)}\n@end`;
      }
      return `@image${attrStr}\n@end`;
    }

    case 'gallery': {
      const imgs = node.images.map(img => `![${img.alt || ''}](${img.src})`).join('\n');
      return `@gallery\n${imgs}\n@end`;
    }

    case 'youtube': {
      const parts = [`videoId=${node.videoId}`];
      if (node.startTime) parts.push(`startTime=${node.startTime}`);
      if (node.endTime) parts.push(`endTime=${node.endTime}`);
      return `@youtube(${parts.join(', ')})`;
    }

    case 'tweet':
      return `@tweet(url=${node.url})`;

    case 'bluesky':
      return `@bluesky(url=${node.url})`;

    case 'spotify':
      return `@spotify(url=${node.url})`;

    case 'vimeo':
      return `@vimeo(videoId=${node.videoId})`;

    case 'embed_post':
      return `@embed-post(url=${node.url})`;

    case 'embed_pub':
      return `@embed-pub(url=${node.url})`;

    case 'footnote': {
      const inner = node.children.map(c => renderBlock(c)).join('\n\n');
      return `@footnote(${node.number})\n${inner}\n@end`;
    }

    case 'latex_block':
      return `@latex\n${node.text}\n@end`;

    case 'generic_embed': {
      const attrs = formatAttrs(node.attrs);
      return `@${node.name}${attrs}`;
    }
  }
}

function renderListItem(node: BlockNode, prefix: string): string {
  if (node.type !== 'list_item') return prefix + renderBlock(node);
  const blocks = node.children;
  if (blocks.length === 0) return prefix;

  const first = renderBlock(blocks[0]);
  const rest = blocks.slice(1).map(b => '  ' + renderBlock(b));
  return prefix + first + (rest.length ? '\n' + rest.join('\n') : '');
}

function formatAttrs(attrs: Record<string, string | number | boolean | undefined | null>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${k}=${v}`);
  }
  return parts.length > 0 ? `(${parts.join(', ')})` : '';
}

// --- Public API ---

export function decompile(pmJson: string | object): SubDocument {
  const pm = typeof pmJson === 'string' ? JSON.parse(pmJson) : pmJson;
  const body = decompileBlock(pm) as BlockNode & { type: 'doc' };
  return { body };
}

export function render(doc: SubDocument): string {
  const parts: string[] = [];

  if (doc.frontmatter) {
    const fmLines = ['---'];
    for (const [k, v] of Object.entries(doc.frontmatter)) {
      if (v !== undefined) fmLines.push(`${k}: ${v}`);
    }
    fmLines.push('---');
    parts.push(fmLines.join('\n'));
  }

  parts.push(renderBlock(doc.body));

  return parts.join('\n\n') + '\n';
}
