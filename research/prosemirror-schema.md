# Substack ProseMirror Schema — Complete Catalog

Extracted from live Substack editor at `transpacific.substack.com` on 2026-02-27.

## Key Discovery: Two JSON Dialects

The **API format** (stored in `draft_body`/`body`) uses **snake_case**:
- `bullet_list`, `list_item`, `code_block`, `em`, `strong`

The **live ProseMirror schema** uses **camelCase**:
- `bulletList`, `listItem`, `codeBlock`, `italic`, `bold`

Round-tripping must handle this mapping.

## API Endpoints

| Endpoint | Method | Auth | Returns |
|---|---|---|---|
| `/api/v1/drafts/{id}` | GET | cookie (`connect.sid`) | `draft_body` (PM JSON string), `body` (PM JSON string if published), metadata |
| `/api/v1/drafts/{id}` | PUT | cookie | Update draft (send `draft_body` as PM JSON string) |
| `/api/v1/drafts/{id}` | DELETE | cookie | Delete draft |
| `/api/v1/posts/{slug}` | GET | optional | `body_html` (rendered HTML string), `truncated_body_text` |
| `/api/v1/archive?sort=new&limit=N&offset=N` | GET | optional | Array of post metadata (no body content) |

**Key insight**: The drafts API is the golden path. It gives us raw ProseMirror JSON both ways (read + write). Published posts only return HTML.

## Node Types (76 total)

### Content Blocks (markdown-compatible)
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `paragraph` | block | `inline*` | — | Standard paragraph |
| `heading` | block | `inline*` | `level` (1-6, default 1) | H1-H6 |
| `blockquote` | block | `block+` | — | Standard blockquote |
| `bulletList` / `bullet_list` | block, list | `listItem+` | — | Unordered list |
| `orderedList` / `ordered_list` | block, list | `listItem+` | `start` (default 1), `type` | Ordered list |
| `listItem` / `list_item` | — | `paragraph block*` | — | List item |
| `horizontalRule` / `horizontal_rule` | block | — | — | Atom. `---` |
| `hardBreak` / `hard_break` | inline | — | — | Atom. `<br>` |
| `text` | inline | — | — | Text node |

### Code Blocks
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `codeBlock` / `code_block` | block | `text*` | `language` | Basic code block |
| `highlighted_code_block` | block | `text*` | `language` (default "plaintext"), `nodeId` | Syntax-highlighted code block |
| `preformatted_text_block` | block | `text*` | `params`, `language` (default "en") | Preformatted text |

### Substack-Specific Blocks
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `pullquote` | block | `block+` | `align`, `color` | Pull quote widget |
| `calloutBlock` | block | `block+` | — | Callout/info box |
| `captionedImage` | block | `block caption*` | — | Image with caption container |
| `image2` | — | — | `src`, `fullscreen`, `imageSize`, `height`, `width`, `resizeWidth`, `bytes`, `type`, `belowTheFold`, `topImage`, `internalRedirect`, `isProcessing`, `align`, `offset` | Atom. Main image node |
| `image3` | block | `inline*` | `src`, `alt`, `title`, `href`, `width`, `height`, `size`, `align` | Newer image node |
| `imageGallery` | block | — | `gallery`, `isEditorNode` | Atom. Image gallery |
| `caption` | block | `text*` | — | Image/widget caption |
| `ctaCaption` | block | `text*` | — | CTA button caption |
| `footnote` | block | `block+` | `number` | Footnote content |
| `footnoteAnchor` | inline | — | `number` | Atom. Inline footnote ref |
| `paywall` | block | — | — | Atom. Paywall divider |
| `subscribeWidget` | block | `ctaCaption` | `url`, `text`, `language` | Subscribe button |
| `button` | block | — | `url`, `text`, `action`, `class` | Atom. CTA button |
| `captionedShareButton` | block | `ctaCaption` | — | Share button with caption |
| `captionedWriterReferralButton` | block | `ctaCaption` | — | Writer referral button |

### Embeds
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `youtube2` | block | — | `videoId`, `startTime`, `endTime` | Atom. YouTube embed (block) |
| `youtube` | inline | — | `videoId` | Atom. YouTube embed (legacy inline) |
| `vimeo` | block | — | `videoId`, `videoKey`, `belowTheFold` | Atom. Vimeo embed |
| `twitter2` | block | — | `url`, `full_text`, `username`, `name`, `profile_image_url`, `date`, `photos`, `quoted_tweet`, `reply_count`, `retweet_count`, `like_count`, `impression_count`, `expanded_url`, `video_url`, `belowTheFold` | Atom. Tweet embed |
| `twitter` | inline | — | `url` | Atom. Tweet (legacy inline) |
| `bluesky` | block | — | | Atom. Bluesky embed |
| `spotify2` | block | — | | Atom. Spotify embed |
| `spotify` | inline | — | | Atom. Spotify (legacy) |
| `soundcloud` | block | — | | Atom. SoundCloud embed |
| `instagram` | block | — | | Atom. Instagram embed |
| `tiktok` | block | — | | Atom. TikTok embed |
| `pinterest` | block | — | | Atom. Pinterest embed |
| `bandcamp` | block | — | | Atom. Bandcamp embed |
| `applePodcast` | block | — | | Atom. Apple Podcast embed |
| `opensea` | block | — | | Atom. OpenSea NFT embed |
| `datawrapper` | block | — | | Atom. Datawrapper chart |
| `gitgist` | block | — | | Atom. GitHub Gist embed |
| `lichess` | block | — | | Atom. Lichess embed |

### Media
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `audio` | block | — | | Atom. Audio player |
| `audioUrl` | block | — | | Atom. Audio URL embed |
| `video` | block | — | | Atom. Video player |
| `file` | block | — | | Atom. File attachment |
| `pdf` | block | — | | Atom. PDF embed |
| `xlsx` | block | — | | Atom. Excel embed |
| `ebook` | block | — | | Atom. eBook embed |
| `kindle` | block | — | | Atom. Kindle embed |
| `comic` | block | — | | Atom. Comic viewer |

### Substack Platform Widgets
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `embeddedPost` | block | — | | Atom. Embedded Substack post |
| `embeddedPublication` | block | — | | Atom. Embedded publication |
| `poll` | block | — | | Atom. Poll widget |
| `recipe` | block | — | | Atom. Recipe card |
| `referral_link` | block | — | | Atom. Referral link |
| `referralTier` | block | — | | Atom. Referral tier widget |
| `sponsorshipCampaign` | block | — | | Atom. Sponsorship |
| `fpRecircBlock` | block | — | | Atom. Recirculation block |
| `augmentation_placeholder` | block | — | | Atom. AI augmentation |
| `digestPostEmbed` | block | — | | Atom. Digest embed |
| `templateComment` | block | — | | Atom. Template comment |
| `meeting` | block | — | | Atom. Meeting link |

### Inline Nodes
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `mention` | inline | — | `id`, `label`, `mentionSuggestionChar` | Atom. @mention |
| `substack_mentions_extension` | inline | — | `id`, `label`, `mentionSuggestionChar` | Atom. Extended mention |
| `inline_latex` | inline | — | | Atom. Inline LaTeX |
| `latex_block` | block | — | | Atom. Block LaTeX |
| `cashtag` | inline | — | | Atom. $CASHTAG |

### Social/Community
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `communityChat` | block | — | | Atom. Community chat |
| `communityPost` | block | — | | Atom. Community post |
| `comment` | block | — | | Atom. Comment embed |
| `directMessage` | block | — | | Atom. DM embed |

### Prediction Markets
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `polymarket` | block | — | | Atom. Polymarket embed |
| `prediction_market` | block | — | | Atom. Prediction market |
| `manifold` | block | — | | Atom. Manifold Markets |

### Misc
| Node | Group | Content | Attrs | Notes |
|---|---|---|---|---|
| `fragmentNode` | block | `block+` | — | Wrapper/fragment |
| `assetError` | block | — | | Atom. Error placeholder |
| `install_substack_app` | block | — | | Atom. App install CTA |
| `preview_in_substack_app` | block | — | | Atom. App preview CTA |
| `substack_mentions` | block | — | | Atom. Mentions block |

## Mark Types (7 total)

| Mark | Attrs | Excludes | Notes |
|---|---|---|---|
| `link` / `a` | `href`, `target` (default "_blank"), `rel`, `class` | — | Hyperlink |
| `bold` / `strong` | — | — | Bold text |
| `italic` / `em` | — | — | Italic text |
| `code` | — | `_` (excludes all) | Inline code |
| `strike` | — | — | Strikethrough |
| `subscript` | — | — | Subscript |
| `superscript` | — | — | Superscript (used for footnotes) |

## Sample ProseMirror JSON (API format)

```json
{
  "type": "doc",
  "content": [
    {
      "type": "paragraph",
      "content": [
        { "type": "text", "text": "Hello " },
        { "type": "text", "marks": [{ "type": "em" }], "text": "world" }
      ]
    },
    {
      "type": "heading",
      "attrs": { "level": 1 },
      "content": [
        { "type": "text", "text": "Section Title" }
      ]
    },
    {
      "type": "highlighted_code_block",
      "attrs": { "language": "python", "nodeId": null },
      "content": [
        { "type": "text", "text": "print('hello')" }
      ]
    },
    {
      "type": "pullquote",
      "attrs": { "align": null, "color": null },
      "content": [
        { "type": "paragraph", "content": [{ "type": "text", "text": "A pull quote" }] }
      ]
    }
  ]
}
```

## Name Mapping (API -> Editor)

| API (snake_case) | Editor (camelCase) |
|---|---|
| `bullet_list` | `bulletList` |
| `ordered_list` | `orderedList` |
| `list_item` | `listItem` |
| `code_block` | `codeBlock` |
| `horizontal_rule` | `horizontalRule` |
| `hard_break` | `hardBreak` |
| `em` | `italic` |
| `strong` | `bold` |

Note: `highlighted_code_block`, `pullquote`, `captionedImage`, `image2`, `footnoteAnchor` etc. use the SAME name in both formats.
