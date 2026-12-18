# Notebook: private research notes with slides — design

## Intent
A private space inside Flavor Radar where Subhajit writes research thoughts and, at conferences, captures a
talk's slides (Indico/Drive link, PDF, photo, screenshot) and writes notes **beside** each slide, not on it.
It must work the same on the laptop (website) and the phone (Android app and phone browser).
Why: capture ideas while fresh, especially during talks, and find them again later next to the papers they concern.

## Goals
- Notebook tab, owner-only (shown only when logged in as Admin), on the website and in the app.
- Pages: title, date, labels (conference name, topic tags), and an ordered list of blocks.
- Block types:
  - **Text**: light formatting (headings, bold, italic, lists, links) and LaTeX (`$...$`, `$$...$$`).
  - **Deck**: a slide deck from an Indico/Drive/any PDF link or an uploaded PDF; shown page by page,
    slide image on the left, a note box on the right (stacked on phones). Per-deck general note at the top.
    "Hide slides without notes" toggle.
  - **Slide**: a single image (photo from camera, file, or pasted screenshot) or a link, with a note beside it.
- Add, reorder (up/down), and delete blocks; autosave.
- Typing `arXiv:2409.12345` (or a bare new-style id) in any note links that paper; the paper's card on the
  site shows "In your notebook" linking back.
- Search across all pages (titles, labels, notes).
- Offline (decided: basic): if the connection drops while a page is open, nothing typed is lost; drafts are
  kept on the device and saved when back online. Opening the Notebook and creating pages need a connection.

## Non-goals
- Drawing or writing on top of slides (annotation stays beside the slide).
- Sharing pages publicly or with collaborators (may come later).
- Real-time collaboration, version history UI (git history exists if ever needed).
- Native (Compose) notebook screens in the app.

## Anti-goals
- Any notebook content, image or link becoming visible to visitors of the public site.
- Losing a note because the network dropped at a conference.
- A heavy editor that is slow on a phone.

## Constraints (from the project)
- Static GitHub Pages site, no build step, vanilla JS (assets/app.js, style.css). External libraries only
  from cdnjs/jsdelivr with pinned versions.
- Owner data lives in the private repo `SubhajitIITG/arxiv_radar_library`, written from the browser through
  the GitHub Contents API with the Admin key (fine-grained token: Contents read/write on that repo only).
  The key cannot trigger workflows in the public repo.
- Indico does not reliably allow other sites to embed or fetch its files; some talks are login-only.
- Private images cannot be loaded with a plain `<img src>`; they must be fetched with the token and shown
  as blob URLs (the site already does this for the profile photo).
- Android app: Kotlin/Compose; owner key stored in `Owner` prefs (`token`); CI builds the APK.

## Approaches (considered)
- **A. Build once on the website; the app shows that page in a WebView tab. — chosen by Subhajit.**
  One notebook, identical on all devices; app needs a connection to open it; offline drafts kept locally.
- B. Website plus a native app version: better offline, about double the work, two versions drift apart.
- C. Website only, phone uses Chrome / home-screen shortcut: least work, not inside the app.

For Indico links:
- **Chosen: a workflow in the private repo.** The site writes a small request file
  (`private/notebook/queue/<id>.json` with the URL); a GitHub Actions workflow in `arxiv_radar_library`
  runs on that push, downloads the file (following Indico/Drive redirects), renders pages to images with
  `pdftoppm`, commits them under `private/notebook/decks/<deck-id>/`, writes `meta.json` (page count,
  source URL, status), and deletes the request. The site polls `meta.json` and shows "Fetching slides…"
  until ready (about a minute). Failure (login-only or not a PDF) sets status `failed` with a reason, and
  the deck block offers "Upload the PDF instead".
- Rejected: fetching in the browser (blocked by CORS); a public proxy (would expose private links);
  triggering the public repo's workflow (the key lacks permission).

## Design

### Storage (private repo, under `private/notebook/`)
- `index.json` — list of pages: `{id, title, date, labels, updated, papers:[arXiv ids]}` (for list + search +
  paper back-links without loading every page).
- `pages/<page-id>.json` — `{id, title, date, labels, blocks:[...]}`.
  - text block: `{id, type:"text", md}`
  - deck block: `{id, type:"deck", deck:"<deck-id>", note, notes:{"<page-no>": md}}`
  - slide block: `{id, type:"slide", img:"<path>"|null, url:"<link>"|null, note}`
- `decks/<deck-id>/meta.json` — `{source, title, pages, status:"queued|ready|failed", reason}`;
  `decks/<deck-id>/p001.webp …` (about 1600 px wide), `decks/<deck-id>/source.pdf` if under 25 MB.
- `img/<page-id>/<block-id>.webp` — single slides/photos, downscaled in the browser to about 1600 px.
- Every write is a Contents API PUT with the file's current sha; on conflict, refetch, merge, retry
  (same pattern as jobs_track.json).

### Uploaded PDFs (no workflow needed)
Rendered in the browser with PDF.js (pinned, from cdnjs): each page to a WebP at about 1600 px, uploaded one
by one with a progress bar; `meta.json` written as `ready`.

### Editing and saving
- Note boxes are plain textareas with a live preview (Markdown subset + LaTeX via the site's existing
  MathJax/KaTeX typesetting). Tap a rendered note to edit it.
- Autosave 1.5 s after typing stops. Each pending page is also kept in localStorage (`ar-nb-draft-<id>`)
  until the PUT succeeds; on load, a newer local draft wins and is re-saved. A small status shows
  "Saved", "Saving…", or "Offline — will save".
- Images are uploaded immediately when added; if the upload fails, the block keeps the image in IndexedDB
  and retries when back online.

### Screens
- **Notebook list**: search box, "+ New page", pages newest first with labels and a snippet.
- **Page**: editable title/date/labels; blocks in order; "+ Text", "+ Slides (link or PDF)",
  "+ Photo / screenshot" (camera or file input with `capture`, and Ctrl+V paste on the laptop).
- **Deck view**: two columns (slide | note) at ≥ 900 px width, stacked below that; tapping a slide opens
  it full screen (pinch-zoom on phones).
- Papers: a paper card shows "In your notebook" when its id appears in `index.json`.

### App (Android)
- Bottom bar (decided): Today, For you, Explore, Library, Notebook. People moves inside Explore (a "People"
  entry at the top of Explore opens the existing People screen).
- New owner-only tab "Notebook" (vector icon in the same style), a WebView opening
  `https://subhajitiitg.github.io/arxiv_radar/#notebook?app=1` (app mode hides the site's own navigation).
- The app passes the owner key to the page by setting `localStorage["ar-admin"]` before load
  (via `evaluateJavascript` on a blank same-origin page, or a JS interface), so the user does not log in twice.
- WebView supports file chooser and camera (`onShowFileChooser`, CAMERA permission requested when used),
  DOM storage and IndexedDB enabled; back button navigates within the notebook.

### Privacy
- The Notebook tab, routes, and "In your notebook" badges render only when `ADMIN` is set.
- Nothing is written to the public repo; the deck workflow runs only in the private repo.
- Drive links are stored as given; their previews only appear when the file is shared "anyone with the link".

## Calls made by Claude (please check)
- Image format WebP at about 1600 px, which keeps a 40-slide deck around 5 MB; a year of conferences should stay well under 1 GB
  in the private repo.
- Markdown subset rather than a rich-text (Word-style toolbar) editor, for speed on phones; a small toolbar
  with bold / list / equation buttons inserts the Markdown.
- Deck fetching uses the private repo's Actions minutes (private repos have a free monthly allowance;
  one deck is about 1 minute).

- The deck workflow file is committed to `arxiv_radar_library` by Claude (the Admin key cannot write
  workflow files). It declares `permissions: contents: write`, runs only on pushes under
  `private/notebook/queue/**`, and rebases before pushing (update.yml also pushes to that repo). If Actions
  turns out to be disabled there, Subhajit enables it in that repo's settings; until then link decks stay
  "queued" and "Upload the PDF instead" is offered.
- Links handled: direct PDF links, Google Drive file links, and Indico contribution/event pages (the
  workflow finds the attachments; if a talk has several, it takes the slides file, preferring PDF).
  PowerPoint files (`.pptx`, `.ppt`) are converted with LibreOffice in the workflow; Keynote (`.key`)
  cannot be converted there and fails with a reason asking for a PDF; an uploaded `.pptx` also goes through the workflow
  (uploaded to the queue as a file instead of a link).
- Version 1 shows the "In your notebook" badge on the website only; the app's native screens do not show it.

## Left to the builder
- Exact Markdown subset and the toolbar layout.
- Polling intervals and retry/backoff numbers.
- Visual details within the existing Design v3 (Astryx-style) tokens.
