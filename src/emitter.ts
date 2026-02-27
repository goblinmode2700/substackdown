/**
 * ProseMirror JSON Emitter
 *
 * Converts SubstackDown AST -> ProseMirror JSON (API format, snake_case).
 */

import type { BlockNode, InlineNode, Mark } from './types.js';

interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: PMMarkJSON[];
}

interface PMMarkJSON {
  type: string;
  attrs?: Record<string, unknown>;
}

function emitMark(mark: Mark): PMMarkJSON {
  switch (mark.type) {
    case 'bold': return { type: 'strong' };
    case 'italic': return { type: 'em' };
    case 'code': return { type: 'code' };
    case 'strike': return { type: 'strike' };
    case 'subscript': return { type: 'subscript' };
    case 'superscript': return { type: 'superscript' };
    case 'link': return { type: 'link', attrs: { href: mark.href, target: '_blank' } };
  }
}

function emitInline(node: InlineNode): PMNode | PMNode[] {
  switch (node.type) {
    case 'text': {
      const pm: PMNode = { type: 'text', text: node.text };
      if (node.marks && node.marks.length > 0) {
        pm.marks = node.marks.map(emitMark);
      }
      return pm;
    }
    case 'hard_break':
      return { type: 'hard_break' };
    case 'footnote_ref':
      return { type: 'footnoteAnchor', attrs: { number: node.number } };
    case 'inline_latex':
      return { type: 'inline_latex', attrs: { content: node.text } };
  }
}

function emitInlineContent(nodes: InlineNode[]): PMNode[] {
  const result: PMNode[] = [];
  for (const node of nodes) {
    const emitted = emitInline(node);
    if (Array.isArray(emitted)) {
      result.push(...emitted);
    } else {
      result.push(emitted);
    }
  }
  return result;
}

export function emitBlock(node: BlockNode): PMNode {
  switch (node.type) {
    case 'doc':
      return {
        type: 'doc',
        content: node.children.map(emitBlock),
      };

    case 'paragraph': {
      const content = emitInlineContent(node.children);
      return content.length > 0
        ? { type: 'paragraph', content }
        : { type: 'paragraph' };
    }

    case 'heading':
      return {
        type: 'heading',
        attrs: { level: node.level },
        content: emitInlineContent(node.children),
      };

    case 'blockquote':
      return {
        type: 'blockquote',
        content: node.children.map(emitBlock),
      };

    case 'bullet_list':
      return {
        type: 'bullet_list',
        content: node.children.map(emitBlock),
      };

    case 'ordered_list':
      return {
        type: 'ordered_list',
        attrs: { start: node.start },
        content: node.children.map(emitBlock),
      };

    case 'list_item':
      return {
        type: 'list_item',
        content: node.children.map(emitBlock),
      };

    case 'code_block':
      return {
        type: 'highlighted_code_block',
        attrs: { language: node.language, nodeId: null },
        content: [{ type: 'text', text: node.text }],
      };

    case 'horizontal_rule':
      return { type: 'horizontal_rule' };

    case 'pullquote':
      return {
        type: 'pullquote',
        attrs: { align: node.attrs.align || null, color: node.attrs.color || null },
        content: node.children.map(emitBlock),
      };

    case 'callout':
      return {
        type: 'calloutBlock',
        content: node.children.map(emitBlock),
      };

    case 'paywall':
      return { type: 'paywall' };

    case 'subscribe': {
      const ctaContent = emitInlineContent(node.children);
      return {
        type: 'subscribeWidget',
        attrs: { url: '%%checkout_url%%', text: 'Subscribe', language: 'en' },
        content: [
          ctaContent.length > 0
            ? { type: 'ctaCaption', content: ctaContent }
            : { type: 'ctaCaption' },
        ],
      };
    }

    case 'button':
      return {
        type: 'button',
        attrs: {
          url: node.url,
          text: node.text,
          action: node.action || null,
          class: node.class || null,
        },
      };

    case 'share_button':
      return {
        type: 'captionedShareButton',
        content: [{ type: 'ctaCaption' }],
      };

    case 'image': {
      const imgNode: PMNode = {
        type: 'captionedImage',
        content: [
          {
            type: 'image2',
            attrs: {
              src: node.src,
              fullscreen: node.fullscreen ?? false,
              imageSize: node.imageSize || 'normal',
              height: node.height || null,
              width: node.width || null,
              resizeWidth: null,
              bytes: null,
              alt: node.alt || null,
              type: null,
              belowTheFold: false,
              topImage: false,
              internalRedirect: null,
              isProcessing: false,
              align: 'center',
              offset: false,
            },
          },
        ],
      };
      if (node.caption && node.caption.length > 0) {
        imgNode.content!.push({
          type: 'caption',
          content: emitInlineContent(node.caption),
        });
      }
      return imgNode;
    }

    case 'gallery':
      return {
        type: 'imageGallery',
        attrs: {
          gallery: node.images.map(img => ({
            src: img.src,
            alt: img.alt || null,
          })),
          isEditorNode: true,
        },
      };

    case 'youtube':
      return {
        type: 'youtube2',
        attrs: {
          videoId: node.videoId,
          startTime: node.startTime || null,
          endTime: node.endTime || null,
        },
      };

    case 'tweet':
      return {
        type: 'twitter2',
        attrs: { url: node.url, belowTheFold: false },
      };

    case 'bluesky':
      return {
        type: 'bluesky',
        attrs: { url: node.url },
      };

    case 'spotify':
      return {
        type: 'spotify2',
        attrs: { url: node.url },
      };

    case 'vimeo':
      return {
        type: 'vimeo',
        attrs: { videoId: node.videoId, belowTheFold: false },
      };

    case 'embed_post':
      return {
        type: 'embeddedPost',
        attrs: { url: node.url },
      };

    case 'embed_pub':
      return {
        type: 'embeddedPublication',
        attrs: { url: node.url },
      };

    case 'footnote':
      return {
        type: 'footnote',
        attrs: { number: node.number },
        content: node.children.map(emitBlock),
      };

    case 'latex_block':
      return {
        type: 'latex_block',
        attrs: { content: node.text },
      };

    case 'generic_embed':
      return {
        type: node.name,
        attrs: node.attrs,
      };
  }
}

export function emit(doc: BlockNode & { type: 'doc' }): string {
  const pm = emitBlock(doc);
  return JSON.stringify(pm, null, 2);
}
