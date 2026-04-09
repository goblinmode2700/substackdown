/**
 * TipTap Webview Script
 *
 * Runs inside the VS Code webview panel.
 * Creates a TipTap editor that syncs bidirectionally with the .sub source editor.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node, Mark } from '@tiptap/core';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';

// Declare VS Code API
declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

// --- Custom TipTap Extensions for Substack-specific nodes ---

// Footnote anchor (inline atom)
const FootnoteAnchor = Node.create({
  name: 'footnoteAnchor',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { number: { default: 1 } };
  },
  parseHTML() { return [{ tag: 'sup.footnote-anchor' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['sup', { class: 'footnote-ref', style: 'color: #ff6719; cursor: default;' },
      `[${HTMLAttributes.number}]`
    ];
  },
});

// Footnote block
const Footnote = Node.create({
  name: 'footnote',
  group: 'block',
  content: 'block+',
  addAttributes() {
    return { number: { default: 1 } };
  },
  parseHTML() { return [{ tag: 'div.footnote-block' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'footnote', style: 'font-size: 0.9em; color: #6b6b6b; border-top: 1px solid #e5e5e5; padding-top: 12px; margin-top: 2em;' },
      ['span', { class: 'fn-num', style: 'font-weight: 700;' }, `${HTMLAttributes.number}.`],
      ['div', {}, 0],
    ];
  },
});

// Paywall divider (atom block)
const Paywall = Node.create({
  name: 'paywall',
  group: 'block',
  atom: true,
  parseHTML() { return [{ tag: 'div.paywall' }]; },
  renderHTML() {
    return ['div', { class: 'atom-block', style: 'border-color: #ff6719;' },
      ['div', { class: 'atom-label', style: 'color: #ff6719;' }, 'Paywall'],
    ];
  },
});

// Pullquote
const Pullquote = Node.create({
  name: 'pullquote',
  group: 'block',
  content: 'block+',
  addAttributes() {
    return {
      align: { default: null },
      color: { default: null },
    };
  },
  parseHTML() { return [{ tag: 'div.pullquote-block' }]; },
  renderHTML() {
    return ['div', { class: 'pullquote', style: 'border-left: none; text-align: center; font-size: 1.4em; font-style: italic; margin: 2em 0;' }, 0];
  },
});

// Callout block
const CalloutBlock = Node.create({
  name: 'calloutBlock',
  group: 'block',
  content: 'block+',
  parseHTML() { return [{ tag: 'div.callout-block' }]; },
  renderHTML() {
    return ['div', { class: 'callout', style: 'background: #fef3e2; border-left: 4px solid #ff6719; border-radius: 0 6px 6px 0; padding: 16px 20px; margin: 1.5em 0;' }, 0];
  },
});

// Subscribe widget (atom block)
const SubscribeWidget = Node.create({
  name: 'subscribeWidget',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      url: { default: '%%checkout_url%%' },
      text: { default: 'Subscribe' },
      language: { default: 'en' },
    };
  },
  content: 'ctaCaption?',
  parseHTML() { return [{ tag: 'div.subscribe-widget-block' }]; },
  renderHTML() {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Subscribe Widget'],
    ];
  },
});

// CTA Caption (used inside subscribe/share)
const CtaCaption = Node.create({
  name: 'ctaCaption',
  group: 'block',
  content: 'inline*',
  parseHTML() { return [{ tag: 'div.cta-caption' }]; },
  renderHTML() {
    return ['div', { class: 'cta-caption' }, 0];
  },
});

// Button (atom)
const ButtonNode = Node.create({
  name: 'button',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      url: { default: '' },
      text: { default: '' },
      action: { default: null },
      class: { default: null },
    };
  },
  parseHTML() { return [{ tag: 'div.button-block' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block', style: 'text-align: center;' },
      ['a', {
        href: HTMLAttributes.url,
        style: 'display: inline-block; background: #ff6719; color: white; padding: 10px 28px; border-radius: 4px; text-decoration: none; font-weight: 600;',
      }, HTMLAttributes.text || 'Button'],
    ];
  },
});

// Share button (atom)
const CaptionedShareButton = Node.create({
  name: 'captionedShareButton',
  group: 'block',
  atom: true,
  content: 'ctaCaption?',
  parseHTML() { return [{ tag: 'div.share-button-block' }]; },
  renderHTML() {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Share Button'],
    ];
  },
});

// Captioned image
const CaptionedImage = Node.create({
  name: 'captionedImage',
  group: 'block',
  content: 'image2 caption?',
  parseHTML() { return [{ tag: 'figure.captioned-image-block' }]; },
  renderHTML() {
    return ['figure', { class: 'captioned-image', style: 'margin: 1.5em 0; text-align: center;' }, 0];
  },
});

// Image2 (inner image node)
const Image2 = Node.create({
  name: 'image2',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: null },
      width: { default: null },
      height: { default: null },
      fullscreen: { default: false },
      imageSize: { default: 'normal' },
      resizeWidth: { default: null },
      bytes: { default: null },
      type: { default: null },
      belowTheFold: { default: false },
      topImage: { default: false },
      internalRedirect: { default: null },
      isProcessing: { default: false },
      align: { default: 'center' },
      offset: { default: false },
    };
  },
  parseHTML() { return [{ tag: 'img.image2' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['img', {
      src: HTMLAttributes.src,
      alt: HTMLAttributes.alt || '',
      style: 'max-width: 100%; height: auto; border-radius: 4px;',
      loading: 'lazy',
    }];
  },
});

// Caption
const Caption = Node.create({
  name: 'caption',
  group: 'block',
  content: 'inline*',
  parseHTML() { return [{ tag: 'figcaption' }]; },
  renderHTML() {
    return ['figcaption', { style: 'font-family: sans-serif; font-size: 14px; color: #6b6b6b; margin-top: 8px;' }, 0];
  },
});

// Image gallery (atom)
const ImageGallery = Node.create({
  name: 'imageGallery',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      gallery: { default: [] },
      isEditorNode: { default: true },
    };
  },
  parseHTML() { return [{ tag: 'div.image-gallery-block' }]; },
  renderHTML({ HTMLAttributes }) {
    const count = (HTMLAttributes.gallery as unknown[])?.length || 0;
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, `Image Gallery (${count} images)`],
    ];
  },
});

// YouTube embed (atom)
const Youtube2 = Node.create({
  name: 'youtube2',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      videoId: { default: '' },
      startTime: { default: null },
      endTime: { default: null },
    };
  },
  parseHTML() { return [{ tag: 'div.youtube-embed' }]; },
  renderHTML({ HTMLAttributes }) {
    const src = `https://www.youtube.com/embed/${HTMLAttributes.videoId}${HTMLAttributes.startTime ? `?start=${HTMLAttributes.startTime}` : ''}`;
    return ['div', { class: 'embed', style: 'margin: 1.5em 0;' },
      ['iframe', { src, style: 'width: 100%; aspect-ratio: 16/9; border: none; border-radius: 8px;', allowfullscreen: 'true' }],
    ];
  },
});

// Twitter embed (atom)
const Twitter2 = Node.create({
  name: 'twitter2',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      url: { default: '' },
      belowTheFold: { default: false },
    };
  },
  parseHTML() { return [{ tag: 'div.tweet-embed' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Tweet'],
      ['div', {}, HTMLAttributes.url],
    ];
  },
});

// Bluesky embed (atom)
const BlueSky = Node.create({
  name: 'bluesky',
  group: 'block',
  atom: true,
  addAttributes() {
    return { url: { default: '' } };
  },
  parseHTML() { return [{ tag: 'div.bluesky-embed' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Bluesky'],
      ['div', {}, HTMLAttributes.url],
    ];
  },
});

// Spotify embed (atom)
const Spotify2 = Node.create({
  name: 'spotify2',
  group: 'block',
  atom: true,
  addAttributes() {
    return { url: { default: '' } };
  },
  parseHTML() { return [{ tag: 'div.spotify-embed' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Spotify'],
      ['div', {}, HTMLAttributes.url],
    ];
  },
});

// Vimeo embed (atom)
const Vimeo = Node.create({
  name: 'vimeo',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      videoId: { default: '' },
      belowTheFold: { default: false },
    };
  },
  parseHTML() { return [{ tag: 'div.vimeo-embed' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'embed', style: 'margin: 1.5em 0;' },
      ['iframe', {
        src: `https://player.vimeo.com/video/${HTMLAttributes.videoId}`,
        style: 'width: 100%; aspect-ratio: 16/9; border: none; border-radius: 8px;',
        allowfullscreen: 'true',
      }],
    ];
  },
});

// Embedded post (atom)
const EmbeddedPost = Node.create({
  name: 'embeddedPost',
  group: 'block',
  atom: true,
  addAttributes() {
    return { url: { default: '' } };
  },
  parseHTML() { return [{ tag: 'div.embedded-post' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Embedded Post'],
      ['div', {}, HTMLAttributes.url],
    ];
  },
});

// Embedded publication (atom)
const EmbeddedPublication = Node.create({
  name: 'embeddedPublication',
  group: 'block',
  atom: true,
  addAttributes() {
    return { url: { default: '' } };
  },
  parseHTML() { return [{ tag: 'div.embedded-pub' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'atom-block' },
      ['div', { class: 'atom-label' }, 'Embedded Publication'],
      ['div', {}, HTMLAttributes.url],
    ];
  },
});

// LaTeX block (atom)
const LatexBlock = Node.create({
  name: 'latex_block',
  group: 'block',
  atom: true,
  addAttributes() {
    return { content: { default: '' } };
  },
  parseHTML() { return [{ tag: 'div.latex-block-node' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['div', {
      class: 'latex-block',
      style: 'font-family: monospace; background: #f7f7f7; padding: 16px; margin: 1.5em 0; border-radius: 3px; text-align: center;',
    }, HTMLAttributes.content];
  },
});

// Inline LaTeX (atom)
const InlineLatex = Node.create({
  name: 'inline_latex',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { content: { default: '' } };
  },
  parseHTML() { return [{ tag: 'span.latex-inline' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['span', {
      class: 'latex-inline',
      style: 'font-family: monospace; background: #f7f7f7; padding: 2px 6px; border-radius: 3px;',
    }, HTMLAttributes.content];
  },
});

// Highlighted code block (Substack's name for code_block)
const HighlightedCodeBlock = Node.create({
  name: 'highlighted_code_block',
  group: 'block',
  content: 'text*',
  code: true,
  defining: true,
  addAttributes() {
    return {
      language: { default: 'plaintext' },
      nodeId: { default: null },
    };
  },
  parseHTML() { return [{ tag: 'pre.highlighted-code' }]; },
  renderHTML({ HTMLAttributes }) {
    return ['pre', {
      class: 'code-block',
      style: 'background: #282c34; color: #abb2bf; border-radius: 6px; padding: 20px; margin: 1.5em 0; overflow-x: auto; font-family: monospace; font-size: 14px; line-height: 1.6;',
    },
      ['div', { class: 'code-lang', style: 'position: absolute; top: 8px; right: 12px; font-size: 11px; color: #636d83; text-transform: uppercase;' }, HTMLAttributes.language],
      ['code', {}, 0],
    ];
  },
});

// --- Initialize TipTap Editor ---

let editor: Editor | null = null;
let isUpdatingFromExtension = false;

function initEditor() {
  editor = new Editor({
    element: document.getElementById('editor')!,
    extensions: [
      StarterKit.configure({
        // Disable built-in code block (we use highlighted_code_block)
        codeBlock: false,
      }),
      Subscript,
      Superscript,
      // Substack-specific extensions
      FootnoteAnchor,
      Footnote,
      Paywall,
      Pullquote,
      CalloutBlock,
      SubscribeWidget,
      CtaCaption,
      ButtonNode,
      CaptionedShareButton,
      CaptionedImage,
      Image2,
      Caption,
      ImageGallery,
      Youtube2,
      Twitter2,
      BlueSky,
      Spotify2,
      Vimeo,
      EmbeddedPost,
      EmbeddedPublication,
      LatexBlock,
      InlineLatex,
      HighlightedCodeBlock,
    ],
    editorProps: {
      attributes: {
        class: 'ProseMirror',
      },
    },
    onUpdate: ({ editor }) => {
      if (isUpdatingFromExtension) return;

      // Send updated content back to VS Code extension
      const json = editor.getJSON();
      vscode.postMessage({
        type: 'contentChanged',
        content: json,
      });
    },
  });
}

// --- Message handling from VS Code extension ---

window.addEventListener('message', (event) => {
  const msg = event.data;

  switch (msg.type) {
    case 'setContent': {
      if (!editor) return;
      isUpdatingFromExtension = true;
      try {
        editor.commands.setContent(msg.content, false);
      } catch (err) {
        showError(`Error setting content: ${err}`);
      }
      isUpdatingFromExtension = false;
      break;
    }
    case 'scrollToLine': {
      // Find element with matching data-line attribute
      const el = document.querySelector(`[data-line="${msg.line}"]`) as HTMLElement;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      break;
    }
    case 'error': {
      showError(msg.message);
      break;
    }
  }
});

function showError(message: string) {
  const errorEl = document.getElementById('error');
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
    setTimeout(() => { errorEl.style.display = 'none'; }, 5000);
  }
}

// --- Scroll sync: webview → extension ---

const editorEl = document.getElementById('editor');
if (editorEl) {
  editorEl.addEventListener('scroll', () => {
    // Find topmost visible element with a data-line
    const elements = editorEl.querySelectorAll('[data-line]');
    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.top >= 0) {
        const line = parseInt(el.getAttribute('data-line') || '1');
        vscode.postMessage({ type: 'scrollToLine', line });
        break;
      }
    }
  }, { passive: true });
}

// --- Initialize ---
initEditor();
