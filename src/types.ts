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

// Source location tracking for scroll sync
export interface SourceLocation {
  line: number; // 1-based line number in .sub source
}

export type BlockNode =
  | { type: 'doc'; children: BlockNode[] }
  | { type: 'paragraph'; children: InlineNode[]; sourceLine?: number }
  | { type: 'heading'; level: number; children: InlineNode[]; sourceLine?: number }
  | { type: 'blockquote'; children: BlockNode[]; sourceLine?: number }
  | { type: 'bullet_list'; children: BlockNode[]; sourceLine?: number }
  | { type: 'ordered_list'; start: number; children: BlockNode[]; sourceLine?: number }
  | { type: 'list_item'; children: BlockNode[]; sourceLine?: number }
  | { type: 'code_block'; language: string; text: string; sourceLine?: number }
  | { type: 'horizontal_rule'; sourceLine?: number }
  | { type: 'pullquote'; attrs: { align?: string; color?: string }; children: BlockNode[]; sourceLine?: number }
  | { type: 'callout'; children: BlockNode[]; sourceLine?: number }
  | { type: 'paywall'; sourceLine?: number }
  | { type: 'subscribe'; children: InlineNode[]; sourceLine?: number }
  | { type: 'button'; url: string; text: string; action?: string; class?: string; sourceLine?: number }
  | { type: 'share_button'; children: InlineNode[]; sourceLine?: number }
  | { type: 'image'; src: string; alt?: string; width?: number; height?: number; fullscreen?: boolean; imageSize?: string; caption?: InlineNode[]; sourceLine?: number }
  | { type: 'gallery'; images: Array<{ src: string; alt?: string }>; sourceLine?: number }
  | { type: 'youtube'; videoId: string; startTime?: number; endTime?: number; sourceLine?: number }
  | { type: 'tweet'; url: string; sourceLine?: number }
  | { type: 'bluesky'; url: string; sourceLine?: number }
  | { type: 'spotify'; url: string; sourceLine?: number }
  | { type: 'vimeo'; videoId: string; sourceLine?: number }
  | { type: 'embed_post'; url: string; sourceLine?: number }
  | { type: 'embed_pub'; url: string; sourceLine?: number }
  | { type: 'footnote'; number: number; children: BlockNode[]; sourceLine?: number }
  | { type: 'latex_block'; text: string; sourceLine?: number }
  | { type: 'generic_embed'; name: string; attrs: Record<string, string>; sourceLine?: number };

export type Node = BlockNode | InlineNode;

// Frontmatter
export interface Frontmatter {
  title?: string;
  subtitle?: string;
  slug?: string;
  audience?: 'everyone' | 'only_paid' | 'founding' | 'paid';
  section?: string;
  post_id?: string;
  send_email?: string;
  schedule?: string;
  [key: string]: string | undefined;
}

export interface SubDocument {
  frontmatter?: Frontmatter;
  body: BlockNode & { type: 'doc' };
}
