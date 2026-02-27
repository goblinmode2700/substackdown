// AST types for the SubstackDown DSL

export type Mark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'code' }
  | { type: 'strike' }
  | { type: 'subscript' }
  | { type: 'superscript' }
  | { type: 'link'; href: string };

export type InlineNode =
  | { type: 'text'; text: string; marks?: Mark[] }
  | { type: 'hard_break' }
  | { type: 'footnote_ref'; number: number }
  | { type: 'inline_latex'; text: string };

export type BlockNode =
  | { type: 'doc'; children: BlockNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'heading'; level: number; children: InlineNode[] }
  | { type: 'blockquote'; children: BlockNode[] }
  | { type: 'bullet_list'; children: BlockNode[] }
  | { type: 'ordered_list'; start: number; children: BlockNode[] }
  | { type: 'list_item'; children: BlockNode[] }
  | { type: 'code_block'; language: string; text: string }
  | { type: 'horizontal_rule' }
  | { type: 'pullquote'; attrs: { align?: string; color?: string }; children: BlockNode[] }
  | { type: 'callout'; children: BlockNode[] }
  | { type: 'paywall' }
  | { type: 'subscribe'; children: InlineNode[] }
  | { type: 'button'; url: string; text: string; action?: string; class?: string }
  | { type: 'share_button'; children: InlineNode[] }
  | { type: 'image'; src: string; alt?: string; width?: number; height?: number; fullscreen?: boolean; imageSize?: string; caption?: InlineNode[] }
  | { type: 'gallery'; images: Array<{ src: string; alt?: string }> }
  | { type: 'youtube'; videoId: string; startTime?: number; endTime?: number }
  | { type: 'tweet'; url: string }
  | { type: 'bluesky'; url: string }
  | { type: 'spotify'; url: string }
  | { type: 'vimeo'; videoId: string }
  | { type: 'embed_post'; url: string }
  | { type: 'embed_pub'; url: string }
  | { type: 'footnote'; number: number; children: BlockNode[] }
  | { type: 'latex_block'; text: string }
  | { type: 'generic_embed'; name: string; attrs: Record<string, string> };

export type Node = BlockNode | InlineNode;

// Frontmatter
export interface Frontmatter {
  title?: string;
  subtitle?: string;
  slug?: string;
  audience?: 'everyone' | 'paid';
  section?: string;
  [key: string]: string | undefined;
}

export interface SubDocument {
  frontmatter?: Frontmatter;
  body: BlockNode & { type: 'doc' };
}
