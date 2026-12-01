# How to use YellowPen

YellowPen turns a screenshot or a piece of text into a short highlight video.
It opens straight into a white editor: settings on the left, your document on the
right. There is no sign-in, timeline or camera zoom.

## Run it locally

Install Node.js 22.12 or newer, then in this folder:

```sh
npm ci
npm run dev
```

Open the URL Vite prints. For a hosted copy, open its HTTPS URL on a laptop or
tablet (768 px wide or more).

## 1. Add a source

- **Drop a screenshot** anywhere on the page, click the drop area, or press ⌘V / Ctrl+V.
- **Paste image** reads a copied image from the clipboard (your browser may ask for permission).
- **Edit text** lets you type or paste words directly and skips OCR.
- **Open saved project** reopens a `.yellowpen` file. You can also drop one onto the page.

Screenshots must be PNG or JPEG, under 12 MB and 25 megapixels.

Every screenshot import asks how to use it:

| Choice | What happens |
| --- | --- |
| **Use as-is** | Keeps the original screenshot on a backdrop. You draw boxes over what matters. No OCR. |
| **Extract text** | Reads the words with in-browser OCR, lets you fix them, then you select words in clean text. |

## 2a. Text: check, then select

OCR keeps the screenshot's shape: indented lines stay indented, wide gaps (tab
stops, table columns) stay wide, and blank lines between paragraphs are kept. The
spacing is stored as plain spaces and line breaks, so it is saved in the project
exactly as you see it. Tabs you type or paste become four spaces. Spacing is
approximate, because the text is redrawn in Arial or Georgia rather than the
screenshot's own font.

After OCR the words appear in an editable field. Fix mistakes (OCR often confuses
`AI` and `Al`), reading order and line breaks, then click **Use this text**
(⌘↵). OCR is English only and runs in your browser; the first read downloads the
model from the same site. **Cancel** stops a read in progress. Changing settings
while OCR runs does not interrupt it.

Drag across a phrase in the document, or click **Select all** (⌘A). The selected
words appear under the document. Click **Animate** (⌘↵).

## 2b. Screenshot: draw boxes

Drag a box on the preview over a word, line or area. Add more boxes; they draw in
the order you made them (up to 32). **Undo box** (⌘Z) removes the last one,
**Clear boxes** removes all. With no boxes, export gives a still composition.

**Use text instead** switches to the text workflow. **Extract this screenshot's
text instead** runs OCR on the current screenshot.

## 3. Style it

The same controls work in both modes:

| Control | Effect |
| --- | --- |
| **Style** (text only) | Built-in presets — Classic, Juniorist, Nepali Comment — and your saved templates. Shows *Custom* once you change something. Choosing a style keeps your timing. |
| **Underline / Highlighter / Black block / Focus** | The highlight effect. Hover (or Tab to) a button to see a small demo using your words. Focus only exists for text. |
| **Ink color** | Underline, marker or block color. Black block defaults to black (the text inside turns white); pick any color for a colored block. Hidden for Focus. A color you picked is kept when you switch effects. |
| **Timing** | Video length (2–20 s) and draw time. The highlight stays on screen after it draws. Draw time is capped to fit the video. |
| **Ink** | Opacity, texture, wobble and roundness of the stroke. *Fade other text* (text only) controls how pale unselected words become. |
| **Text & layout** (text only) | Typeface, size, line spacing, text width and margins. Measured on a 1920 px layout, scaled to 4K. |
| **Branding & templates** (text only) | Source credit (bottom left), website name or uploaded logo (top left), and **Save as template**. Templates are stored in this browser (up to 30) and include layout, ink, source and logo, but not timing or words. |
| **Backdrop** (screenshot only) | Paper, Sand, Slate, Midnight, Lavender, a blurred copy of the screenshot, or a solid color, plus space around, corner radius, shadow and blur. |

Once the preview is open, every change updates it automatically. Ink color, Ink
sliders, Timing, Backdrop and source/website labels redraw instantly as you drag.
Effect, layout and logo changes rebuild the text image; Export, Save and Replay
are disabled for that moment, then come back.

## 4. Preview and export

The preview shows the finished frame. **Replay** (Space) plays the motion.
**← Select other words** (Esc) goes back to selection in text mode.

**Export** (top right) renders the video in a background worker:

- 3840 × 2160, 16:9, 60 FPS, H.264 MP4, no audio.
- Length is whatever you set under Timing.
- A small rocket on the button grows as the export advances and lifts off when the file is ready.
- Progress shows only on the Export button (Preparing… → Exporting N% → Downloaded ✓); **Cancel** stops it. Keep the tab open. Errors appear under the preview.
- The file is named `yellowpen-<date-time>.mp4`.

If the device can't encode 4K/60 the app says so; it never quietly lowers quality.
Use a current desktop Chromium-based browser on HTTPS or localhost.

## 5. Save your work

**Save project** (⌘S) downloads a `.yellowpen` file with the source, words,
selection or boxes, and settings. Your latest preview also autosaves in this
browser and is restored on your next visit. Autosave and templates are tied to the
browser and site address, so keep a project file for anything important.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| ⌘A / Ctrl+A | Select all text (text selection view) |
| ⌘↵ / Ctrl+Enter | Animate, or Use this text while editing |
| Space | Replay the preview |
| Esc | Back to selection; closes hover demos and cancels a box drag |
| ⌘Z / Ctrl+Z | Undo the last box (screenshot mode) |
| ⌘S / Ctrl+S | Save project |
| ⌘V / Ctrl+V | Paste a screenshot |

## Troubleshooting

| Problem | What to do |
| --- | --- |
| No readable text | Use a tighter, clearer crop, or use Edit text and paste the words. |
| Wrong words or order | Correct the OCR text before using it. |
| Animate is disabled | Select visible words, or press Select all. |
| "Excerpt too long" | Shorten the text; long passages exceed the 4K raster limit. |
| Export unsupported | Use HTTPS or localhost in a desktop browser with WebCodecs. |
| Saved style missing | Templates are local to the browser and site address. |
| OCR fails on a hosted site | Deploy the whole `dist/ocr` folder with the build. |

## Publishing your own copy

Run `npm run check`, then deploy the complete `dist/` folder to any static HTTPS
host (build command `npm run build`, publish directory `dist`). No backend, OCR
API key or database is needed.
