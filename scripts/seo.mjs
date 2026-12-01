import { existsSync } from 'node:fs';
import { visualGuide } from './visual-guide.mjs';
/** One canonical origin for HTML metadata and all discovery files. */
export function seoAssets(raw = process.env.SITE_URL || 'https://yellowpen.fromsilicon.com') {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('SITE_URL must be an HTTPS origin, e.g. https://yellowpen.fromsilicon.com');
  const origin = url.origin;
  const guide = `# How to use yellowpen

Yellowpen is an image text highlighter that turns screenshot text into short animated videos. Choose OCR to reconstruct recognized text in a clean template, or Use as-is to preserve the original screenshot on a customizable backdrop.

## How do I animate text in a screenshot?
1. Open the editor on a laptop or tablet. Click Paste image, drop a PNG/JPEG, or choose Edit text. Choose Extract text for animated highlights, or Use as-is for a screenshot with a backdrop.
2. Review the recognized words. Browser OCR currently uses an English model; correct errors before animating.
3. Select a phrase in the document. Choose Underline, Highlighter, Black block, or Focus. Hover over an effect to preview it with your text.
4. Choose a style, or open Ink and Text & layout to adjust color, texture, spacing and timing. Optional source text and uploaded media logos are supported.
5. Click Animate. Then Export to download your video.

## What resolution is the video?
Exports are 3840 × 2160 (16:9), 60 FPS with an adjustable 2–20 second duration. MP4 export requires browser WebCodecs and a compatible encoder. Device support and memory affect whether 4K export succeeds; use a current desktop browser if your tablet cannot export.

## Is the screenshot uploaded?
OCR and rendering run in your browser. The app does not send your screenshot to an OCR server. OCR model files are downloaded from this site on first use. Your latest project is stored locally in this browser; custom templates are also saved locally. Clearing browser storage removes these copies.

## Can I save and reuse my work?
Save a custom template to reuse its styling in this browser. Save project downloads a .yellowpen project containing the source and settings; Open saved project restores it. Keep a downloaded copy for backup.

## Does it work on phones?
The editor is available at viewport widths of 768 pixels or wider for tablets and laptops. Smaller screens show a desktop recommendation. Video export compatibility depends on the browser, not just screen size.

## Is this a static image annotation tool?
The main output is an animated video of reconstructed text. It is useful for documentary quotes, source excerpts and explainer videos. It is not a tool for editing the original screenshot pixel by pixel.

[Open yellowpen](${origin}/)

Powered by [From Silicon](https://fromsilicon.com).
`;
  const llms = `# yellowpen

> A browser-based image text highlighter for turning screenshot text into animated videos.

Yellowpen extracts English text from PNG/JPEG images using browser OCR, rebuilds it in a selectable text template, and animates selected words. Effects include underline, marker, invert and focus. Output is a 2–20 second 3840 × 2160 MP4 at 60 FPS on compatible WebCodecs browsers. Templates can be customized and saved locally. OCR and rendering run locally in the browser. The editor is intended for tablets and laptops, with a minimum 768px viewport. OCR mode reconstructs text; Use as-is preserves the original screenshot with customizable backdrops with optional drag-selected region highlights. Do not describe OCR as native macOS OCR or promise export support on every device.

## Product
- [Editor](${origin}/): Import a screenshot or enter text, select a phrase, animate and export.
- [Usage guide](${origin}/guide.html): Workflow, privacy, requirements and limitations.
- [Markdown guide](${origin}/guide.md): The same guide in plain Markdown.
- [From Silicon](https://fromsilicon.com): Product maker.

This file provides product context; it is not an access policy or a ranking guarantee.
`;
  return { origin, files: {
    'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`,
    'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/</loc></url><url><loc>${origin}/guide.html</loc></url></urlset>`,
    'llms.txt':llms, 'llm.txt':llms, 'guide.md':guide,
    'guide.html':visualGuide(origin)
  }};
}
export function seoPlugin() {
  const {origin,files:generated} = seoAssets();
  // Files committed in public/ (robots.txt, llm.txt, llms.txt) are served as-is by Vite.
  const files = Object.fromEntries(Object.entries(generated).filter(([name]) => !existsSync(new URL(`../public/${name}`, import.meta.url))));
  return { name:'yellowpen-seo',
    transformIndexHtml: html => html.replaceAll('__SITE_URL__', origin),
    configureServer(server) { server.middlewares.use((req,res,next) => { const name=(req.url || '').split('?')[0].slice(1); if (!(name in files)) return next(); res.setHeader('Content-Type',name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.xml')?'application/xml':'text/plain; charset=utf-8');res.end(files[name]); }); },
    generateBundle() { for (const [fileName,source] of Object.entries(files)) this.emitFile({type:'asset',fileName,source}); }
  };
}
