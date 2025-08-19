# On-Page SEO Inspector

A modern Chrome extension that analyzes the currently open page for common on-page SEO issues and content quality. It provides fast, readable insights across meta tags, headings, readability, images, link integrity, outbound links, internal link suggestions, and AI-assisted factual mistake detection.

## Highlights
- Lightweight, no build step required
- Dark/Light theme aware (uses system preference)
- Clean, responsive UI: popup view and resizable panel/tab window
- Optional GPT-powered factual check with your own API key

## Features
- Meta Tag Checker
  - Title, meta description, canonical, robots
  - Open Graph (og:*) tag listing
- Heading Structure Visualizer
  - Counts for H1–H6, duplicate and level-skip issues
  - Expandable tree with “Scroll to heading” on-page highlight
- Readability Analyzer
  - Word count and Flesch Reading Ease score
  - Keyword density analyzer (single or multi-word)
- Image Alt Checker
  - Total images and list of images missing alt attributes
- Broken Link Finder
  - Total/checked/broken/ignored
  - Parallel HEAD/GET checks with progress updates
  - Highlight broken anchors directly on the page
- Internal Linking Suggestions
  - Simple relevance scoring from visible text to internal anchors
  - De-duplicated and ranked suggestions
- Outbound Links Analyzer
  - Classifies external links into dofollow, nofollow, sponsored, and UGC
  - Summaries and per-link details
- Factual Mistakes (AI)
  - Uses your OpenAI API key to review the visible content and flag potential factual mistakes
  - Nicely formatted, structured table with:
    - Excerpt
    - Why it may be incorrect
    - Suggestion / Sources (links)
  - Status indicator and spinner; graceful error handling

## How it works
- Core logic lives in `popup.js` and runs against the active tab via `chrome.scripting.executeScript`
- Views are defined in `popup.html` and `panel.html` and styled by `popup.css`
- Background entry `background.js` opens the resizable panel window when you click the extension toolbar icon
- Permissions and CSP are configured in `manifest.json`

## Installation (Developer Mode)
1. Clone or download this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable “Developer mode”.
4. Click “Load unpacked” and select the project folder.
5. Pin the extension (optional), then click the icon to open the panel or use the popup.

## Using the Extension
- Click the extension icon to open a windowed panel, or use the popup and “Open in Tab/Window” buttons.
- Press “Refresh Analysis” to collect data from the current page.
- Navigate the tabs for specific reports:
  - Meta, Headings, Readability, Images, Broken Links, Internal Suggestions, Outbound Links, Factual Mistakes, Settings.

### Factual Mistakes (AI)
- Go to the “Settings” tab and paste your OpenAI API key (starts with `sk-...`). It is stored locally via `chrome.storage`.
- Open the “Factual Mistakes” tab and click “Run Check”.
- Results render as a structured table (Excerpt, Why incorrect, Suggestion/Sources). If the AI returns a different format, output is gracefully rendered as readable text.

## Privacy & Security
- Your OpenAI API key is stored locally using `chrome.storage.local`.
- The key is only used for API requests you initiate from the extension.
- Network access is limited to the active page and `https://api.openai.com/` per `manifest.json`.

## Permissions
From `manifest.json`:
- `activeTab`, `scripting`, `tabs`: required for analyzing and highlighting content in the active page
- `storage`: to store your OpenAI API key locally
- `host_permissions`: `<all_urls>` for on-page analysis, and `https://api.openai.com/*` for AI checks

## File Overview
- `manifest.json` — Chrome MV3 manifest, permissions, CSP
- `background.js` — Opens the resizable panel window when clicking the extension action
- `popup.html` — Popup UI (also used by panel)
- `panel.html` — Full-size panel/tab view (shares styling and scripts)
- `popup.css` — Global styles, dark/light variables, and component styling
- `popup.js` — All analysis logic and UI rendering

## Development
- No build tools needed; edit files and reload the extension from `chrome://extensions`.
- For UI changes, most components are scoped or referenced by IDs in `popup.html`/`panel.html`.
- Key functions in `popup.js`:
  - `analyzeActiveTab()` — Injects script into the page to collect content, headings, images, and links
  - `renderMeta()`, `renderHeadings()`, `renderReadability()`, `renderImages()` — Tab renderers
  - Links features: `classifyOutbound()`, `renderOutboundView()`, `internalSuggestions()`, `renderInternalView()`
  - Broken links: `checkBrokenLinks()`, `renderBrokenView()`, `highlightBrokenOnPage()`
  - Factual check: `runFactualMistakesCheck()` with helpers `parseFacts()`, `renderFactsTable()`, `formatFacts()`, `renderFactsStatus()`

## Packaging & Publishing
- Ensure version in `manifest.json` is updated (e.g., `1.0.1`).
- Zip these files from the project root:
  - `manifest.json`, `background.js`, `popup.html`, `panel.html`, `popup.css`, `popup.js`
- Submit the zip to the Chrome Web Store Developer Dashboard as an MV3 extension.

## Troubleshooting
- “No active tab” error: ensure a tab is focused and not a Chrome internal page.
- Broken links check slow: large pages may take time; progress counter shows activity.
- Factual Mistakes status shows “Add your API key…”: add a valid key in Settings.
- API errors: check your network and OpenAI billing; see the detailed error shown in the results area.

## License
MIT
