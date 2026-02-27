# Substack API Research

## 1. Does Substack Have a Public/Documented API?

**Short answer: No.** Substack does not have a general-purpose public API for content creation or retrieval.

### Official "Developer API" (Extremely Limited)

Substack has a single official endpoint, documented at [Substack Developer API](https://support.substack.com/hc/en-us/articles/45099095296916-Substack-Developer-API):

- **Endpoint:** `GET https://substack.com/profile/search/linkedin/{linkedin-handle}`
- **Purpose:** Look up Substack profiles by LinkedIn handle
- **Access:** Requires Terms of Use agreement; 3-5 business day approval
- **Limitation:** This is the *only* official endpoint. It does not support post creation, retrieval, or any content operations.

Substack's official support page [explicitly states](https://support.substack.com/hc/en-us/articles/360038433912-Does-Substack-have-an-API): "Substack does not have a public API and does not have a timeline for when/if this would become available."

### Undocumented Internal API (Reverse-Engineered)

Substack's web application uses an internal REST API at `/api/v1/` which has been extensively reverse-engineered by the community. This is what all third-party libraries use. It is **undocumented, unsupported, and can change without notice**.

---

## 2. Retrieving Post Content (Structured Format)

### Public Endpoints (No Auth Required)

#### Archive/Post Listing
```
GET https://{publication}.substack.com/api/v1/archive?sort=new&offset=0&limit=12
```
- Returns paginated list of posts with metadata
- Parameters: `sort` (new/top), `search`, `offset`, `limit`, `type`
- Response includes: post metadata (title, subtitle, slug, canonical_url, cover_image, post_date, etc.)
- Does NOT include full body content in listing

#### Individual Post (by slug)
```
GET https://{publication}.substack.com/api/v1/posts/{post-slug}
```
- Returns full post object for **free/public** posts
- Key response fields:
  - `id` (number)
  - `title` (string)
  - `subtitle` (string)
  - `slug` (string)
  - `post_date` (string)
  - `canonical_url` (string)
  - `body_html` (string) - **full rendered HTML content**
  - `truncated_body_text` (string) - plain text excerpt
  - `cover_image` (string)
  - `audience` (string) - "everyone", "only_paid", etc.
  - `reactions` (object) - like counts
  - `restacks` (number)
  - `postTags` (string[])

#### Individual Post (by ID, global endpoint)
```
GET https://substack.com/api/v1/posts/by-id/{id}
```
- Response: `{ post: SubstackFullPost }`
- Must use global `substack.com` endpoint, not publication-specific hostname

#### Publication Search
```
GET https://substack.com/api/v1/publication/search?query={query}&page=0&limit=25
```
- Headers required: `Origin: https://substack.com`, `Referer: https://substack.com/discover`
- Returns publication metadata, subscriber counts, engagement metrics

### RSS Feed (Alternative)
```
GET https://{publication}.substack.com/feed
```
- Returns RSS 2.0 XML with full HTML content for free posts
- Paywalled content is truncated unless authenticated cookies are provided
- Simple but limited: no structured JSON, no metadata beyond RSS standard

### Paywalled Content
- Requires `substack.sid` cookie from authenticated session
- With valid cookie, `body_html` is returned for subscriber-only posts
- Without auth, paywalled posts return `audience: "only_paid"` and no `body_html`

---

## 3. Creating/Updating Posts Programmatically

### Draft Lifecycle (Undocumented API)

All post creation goes through the draft system. The workflow is:

1. **Create draft** -> 2. **Update draft** -> 3. **Pre-publish check** -> 4. **Publish**

#### Endpoints

```
POST   https://{publication}.substack.com/api/v1/drafts           # Create new draft
GET    https://{publication}.substack.com/api/v1/drafts/{id}      # Get draft
PUT    https://{publication}.substack.com/api/v1/drafts/{id}      # Update draft
DELETE https://{publication}.substack.com/api/v1/drafts/{id}      # Delete draft
GET    https://{publication}.substack.com/api/v1/drafts/{id}/prepublish  # Pre-publish check
POST   https://{publication}.substack.com/api/v1/drafts/{id}/publish    # Publish
POST   https://{publication}.substack.com/api/v1/drafts/{id}/schedule   # Schedule/unschedule
```

#### Draft Management
```
GET https://{publication}.substack.com/api/v1/post_management/drafts?offset=0&limit=25&order_by=draft_updated_at&order_direction=desc
GET https://{publication}.substack.com/api/v1/post_management/published
```

#### Image Upload
```
POST https://{publication}.substack.com/api/v1/image
```

#### Embed
```
GET https://{publication}.substack.com/api/v1/publication/embed
```

#### Create Draft Request Body
```json
{
  "draft_title": "My Post Title",
  "draft_subtitle": "A subtitle",
  "draft_body": "{\"type\":\"doc\",\"content\":[...]}",
  "draft_bylines": [{"id": 12345, "is_guest": false}],
  "audience": "everyone",
  "write_comment_permissions": "everyone",
  "draft_section_id": null,
  "section_chosen": true
}
```

**Important:** `draft_body` is a **JSON string** (not a nested object). It must be `JSON.stringify()`'d before inclusion in the request.

#### Publish Request Body
```json
{
  "send": true,
  "share_automatically": false,
  "post_date": "2025-01-15T12:00:00.000Z"
}
```

---

## 4. ProseMirror/TipTap JSON Format (Internal Editor Schema)

Substack's editor is built on **TipTap** (which wraps ProseMirror). Drafts and notes use ProseMirror-compatible JSON internally.

### Document Root Structure

```json
{
  "type": "doc",
  "content": [
    { "type": "paragraph", "content": [...] },
    { "type": "heading", "attrs": { "level": 2 }, "content": [...] },
    ...
  ]
}
```

For Notes specifically, the root includes a schema version:
```json
{
  "type": "doc",
  "attrs": { "schemaVersion": "v1" },
  "content": [...]
}
```

### Supported Node Types (Draft/Post Body)

| Node Type | Description | Key Attributes |
|-----------|-------------|----------------|
| `paragraph` | Standard text block | - |
| `heading` | Header (h1-h6) | `level` (1-6) |
| `horizontal_rule` | Divider/separator | - |
| `blockquote` | Block quote | - |
| `codeBlock` | Code block with syntax highlighting | `language` (e.g., "python") |
| `captionedImage` | Image with caption | Contains `image2` child + `ctaCaption` |
| `image2` | Image node (inside captionedImage) | `src`, `alt`, `width`, `height`, `resizeWidth`, `fullscreen`, `imageSize`, `bytes`, `type`, `internalRedirect` |
| `ctaCaption` | Caption text for images | - |
| `youtube2` | Embedded YouTube video | `videoId` |
| `embeddedPublication` | Embedded Substack post | `url` |
| `subscribeWidget` | Newsletter subscribe CTA | - |
| `paywall` | Paywall marker | - |
| `bulletList` | Unordered list | Contains `listItem` children |
| `orderedList` | Ordered list | Contains `listItem` children |
| `listItem` | List item | Contains `paragraph` children |

### Supported Note Node Types (Subset)

Notes support a reduced set: `paragraph`, `bulletList`, `orderedList`, `listItem`, `text`.

### Text Marks (Inline Formatting)

| Mark Type | Description | Attributes |
|-----------|-------------|------------|
| `strong` / `bold` | Bold text | - |
| `em` / `italic` | Italic text | - |
| `code` | Inline code | - |
| `underline` | Underlined text | - |
| `link` | Hyperlink | `href` (string) |

### Example: Complete Post Body

```json
{
  "type": "doc",
  "content": [
    {
      "type": "heading",
      "attrs": { "level": 1 },
      "content": [
        { "type": "text", "text": "My Article Title" }
      ]
    },
    {
      "type": "paragraph",
      "content": [
        { "type": "text", "text": "This is " },
        {
          "type": "text",
          "text": "bold and italic",
          "marks": [
            { "type": "strong" },
            { "type": "em" }
          ]
        },
        { "type": "text", "text": " text with a " },
        {
          "type": "text",
          "text": "link",
          "marks": [
            { "type": "link", "attrs": { "href": "https://example.com" } }
          ]
        },
        { "type": "text", "text": "." }
      ]
    },
    {
      "type": "captionedImage",
      "content": [
        {
          "type": "image2",
          "attrs": {
            "src": "https://substackcdn.com/image/...",
            "alt": "Description",
            "width": 1456,
            "height": 819,
            "resizeWidth": 728,
            "fullscreen": false,
            "imageSize": "normal"
          }
        },
        {
          "type": "ctaCaption",
          "content": [
            { "type": "text", "text": "Image caption here" }
          ]
        }
      ]
    },
    {
      "type": "codeBlock",
      "attrs": { "language": "python" },
      "content": [
        { "type": "text", "text": "print('hello world')" }
      ]
    },
    { "type": "paywall" },
    {
      "type": "paragraph",
      "content": [
        { "type": "text", "text": "Subscriber-only content below the paywall." }
      ]
    }
  ]
}
```

### Notes: bodyJson Format

Notes use a `bodyJson` field (not `draft_body`) sent to `POST /api/v1/comment/feed/`:

```json
{
  "bodyJson": {
    "type": "doc",
    "attrs": { "schemaVersion": "v1" },
    "content": [
      {
        "type": "paragraph",
        "content": [
          { "type": "text", "text": "This is a note." }
        ]
      }
    ]
  },
  "tabId": "for-you",
  "surface": "feed",
  "replyMinimumRole": "everyone",
  "attachmentIds": []
}
```

Note link attachments are created first via `POST /api/v1/comment/attachment/`, then referenced by ID.

---

## 5. Authentication Methods

### Cookie-Based Session Auth (Primary Method)

All authenticated requests use the `substack.sid` cookie (also referred to as `connect.sid` in some libraries).

**How to obtain:**
1. Log into Substack in a browser
2. Open DevTools > Application > Cookies
3. Copy the value of the `substack.sid` cookie

**Usage in requests:**
```
Cookie: substack.sid=s%3A...your-session-token...
```

**Key properties:**
- Stays valid for months if you don't sign out
- Even works with MFA enabled (once session is established)
- No API key system exists

### Required Cookies (Full Set)

Some libraries reference three cookies:
- `sid` - Session identifier
- `substack.sid` - Primary session cookie
- `substack.lli` - Last login info

### Required Headers

```
Accept: application/json
Content-Type: application/json
User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ...
Cookie: substack.sid={token}
```

### Login Endpoint

```
POST https://substack.com/api/v1/login
```
Body: `{ "email": "...", "password": "..." }`

**Warning:** Substack has aggressive CAPTCHA protection on programmatic login attempts. Cookie-based auth extracted from browser sessions is more reliable.

---

## 6. Additional Endpoints Reference

### Profile/User
```
GET https://substack.com/api/v1/user/{slug}/public_profile
GET https://substack.com/api/v1/handle/options
GET https://substack.com/api/v1/user/profile/self
GET https://substack.com/api/v1/settings
GET https://substack.com/api/v1/reader/feed/profile/{profileId}?types=note
GET https://substack.com/api/v1/profile/posts?profile_user_id={profileId}
```

### Publication
```
GET https://{publication}.substack.com/api/v1/publication/users
GET https://{publication}.substack.com/api/v1/publication/users/ranked?public=true
GET https://{publication}.substack.com/api/v1/publication_launch_checklist
GET https://{publication}.substack.com/api/v1/recommendations/from/{publication_id}
GET https://{publication}.substack.com/api/v1/categories
GET https://{publication}.substack.com/api/v1/category/public/{id}/{type}
GET https://{publication}.substack.com/api/v1/subscriptions
```

### Comments
```
GET https://substack.com/api/v1/reader/comment/{id}
```

### Notes
```
GET    https://substack.com/api/v1/notes?cursor={cursor}
POST   https://substack.com/api/v1/comment/feed/          # Create note
POST   https://substack.com/api/v1/comment/attachment/     # Create note attachment
```

### Reader
```
GET https://substack.com/api/v1/reader/posts
```

---

## 7. Rate Limits and Protections

- **No documented rate limits** (since the API is undocumented)
- Substack uses aggressive **CAPTCHA challenges** on login and suspicious activity
- The TypeScript library (jakub-k-slys/substack-api) defaults to **25 requests/second** throttling
- Community recommendation: implement reasonable delays between requests, cache results
- Substack may block or throttle IPs making excessive requests

---

## 8. Key Community Libraries

| Library | Language | Focus | URL |
|---------|----------|-------|-----|
| jakub-k-slys/substack-api | TypeScript | Full client: posts, notes, comments, profiles | [GitHub](https://github.com/jakub-k-slys/substack-api) |
| ma2za/python-substack | Python | Draft creation, publishing, image upload | [GitHub](https://github.com/ma2za/python-substack) |
| NHagar/substack_api | Python | Read-only: post retrieval, newsletters | [GitHub](https://github.com/NHagar/substack_api) |
| JPres-Projects/Substack-API | Python | Draft creation with markup syntax, REST API server | [GitHub](https://github.com/JPres-Projects/Substack-API) |
| nelsojona/substack | Python | Substack to Markdown CLI exporter | [GitHub](https://github.com/nelsojona/substack) |

---

## 9. Implications for substackdown

### What is feasible:
1. **Reading public posts** via `/api/v1/posts/{slug}` returns `body_html` (rendered HTML)
2. **Creating drafts** via `POST /api/v1/drafts` with `draft_body` as ProseMirror JSON string
3. **Publishing drafts** via the prepublish + publish workflow
4. **Reading drafts** via `GET /api/v1/drafts/{id}` returns the TipTap/ProseMirror JSON in `draft_body`

### Key architectural consideration:
- **Retrieval** returns `body_html` (rendered HTML) for published posts
- **Creation** requires `draft_body` (ProseMirror/TipTap JSON string)
- There is no documented way to get published post content as ProseMirror JSON (only drafts have it)
- The draft format uses `draft_body` (JSON string of ProseMirror doc)
- The notes format uses `bodyJson` (nested ProseMirror doc object, not stringified)
- A Markdown-to-ProseMirror converter is needed for creating posts from Markdown
- An HTML-to-Markdown converter would be needed for round-tripping published content

### Risks:
- All endpoints are undocumented and may change without notice
- CAPTCHA may block automated access
- Session cookies must be manually extracted from browser
- No official support or guarantees
