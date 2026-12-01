import './style.css';
import type { Project, Region } from '../core/project';
import { createProject, frameCount, parseProject } from '../core/project';
import { backdropSchema, screenshotRect } from '../render/backdrop';
import type { Backdrop } from '../render/backdrop';
import { Renderer } from '../render/renderer';
import { decodeImage } from '../storage/image';
import { loadLocal, packProject, saveLocal, unpackProject } from '../storage/project-store';
import { exportInWorker } from '../export/client';
import { composeText, highlightStyle, recognizeImage } from '../text/document';
import { logoData, presets, readTemplates, saveTemplate, templateSchema } from '../text/template';
import type { TextTemplate } from '../text/template';
import { textTiming } from '../text/timing';
import { normalizeWhitespace } from '../text/ocr-layout';

/* ───────────────────────── Constants ───────────────────────── */

const SAMPLE = 'Video editing is becoming part of everyday storytelling.\nThe tools are getting faster. The ideas still matter.\n\nA small detail can change the entire story.\nGive the important words a moment of their own.';
const OUTPUT = { width: 3840, height: 2160, fps: 60, bitrate: 50_000_000 } as const;
const MAX_REGIONS = 32;
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

type Effect = TextTemplate['effect'];
type View = 'select' | 'edit' | 'preview';
type NumKey = 'fontSize' | 'padding' | 'verticalPadding' | 'textWidth' | 'lineSpacing' | 'roughness' | 'distortion' | 'radius' | 'opacity' | 'dim' | 'videoDuration' | 'highlightDuration';
type BackdropKey = 'distance' | 'blur' | 'radius' | 'shadow';
type Field<K> = { key: K; label: string; min: number; max: number; step: number; format: (v: number) => string };

const seconds = (v: number) => `${v.toFixed(1)} s`;
const percent = (v: number) => `${Math.round(v * 100)}%`;
const plain = (v: number) => String(Math.round(v));

const TIMING: Field<NumKey>[] = [
  { key: 'videoDuration', label: 'Video length', min: 2, max: 20, step: 0.1, format: seconds },
  { key: 'highlightDuration', label: 'Draw time', min: 0.2, max: 18, step: 0.1, format: seconds },
];
const INK: Field<NumKey>[] = [
  { key: 'opacity', label: 'Ink opacity', min: 0, max: 1, step: 0.05, format: percent },
  { key: 'roughness', label: 'Ink texture', min: 0, max: 1, step: 0.05, format: percent },
  { key: 'distortion', label: 'Wobble', min: 0, max: 0.2, step: 0.01, format: v => percent(v / 0.2) },
  { key: 'radius', label: 'Roundness', min: 0, max: 1, step: 0.05, format: percent },
];
const FADE: Field<NumKey> = { key: 'dim', label: 'Fade other text', min: 0, max: 1, step: 0.05, format: percent };
const LAYOUT: Field<NumKey>[] = [
  { key: 'fontSize', label: 'Text size', min: 36, max: 100, step: 1, format: plain },
  { key: 'lineSpacing', label: 'Line spacing', min: 1.2, max: 2, step: 0.01, format: v => `${v.toFixed(2)}×` },
  { key: 'textWidth', label: 'Text width', min: 40, max: 100, step: 1, format: v => `${Math.round(v)}%` },
  { key: 'padding', label: 'Side margin', min: 40, max: 300, step: 10, format: plain },
  { key: 'verticalPadding', label: 'Top / bottom margin', min: 40, max: 300, step: 10, format: plain },
];
const BACKDROP: Field<BackdropKey>[] = [
  { key: 'distance', label: 'Space around', min: 0, max: 30, step: 1, format: plain },
  { key: 'radius', label: 'Corner radius', min: 0, max: 60, step: 1, format: plain },
  { key: 'shadow', label: 'Shadow', min: 0, max: 100, step: 1, format: v => `${Math.round(v)}%` },
  { key: 'blur', label: 'Background blur', min: 0, max: 80, step: 1, format: plain },
];
const EFFECTS: { effect: Effect; label: string }[] = [
  { effect: 'underline', label: 'Underline' }, { effect: 'marker', label: 'Highlighter' },
  { effect: 'invert', label: 'Black block' }, { effect: 'spotlight', label: 'Focus' },
];
/** Per-effect starting ink. A value the user changed is kept when switching effects. */
const EFFECT_DEFAULTS: Record<Effect, { color: string; opacity: number; roughness: number }> = {
  underline: { color: '#D92127', opacity: 1, roughness: 0 },
  marker: { color: '#FFE34D', opacity: 0.65, roughness: 0.45 },
  invert: { color: '#000000', opacity: 1, roughness: 0 },
  spotlight: { color: '#D92127', opacity: 1, roughness: 0 },
};
const BACKDROPS: Record<Backdrop['preset'], string> = {
  paper: 'Paper', sand: 'Sand', slate: 'Slate', midnight: 'Midnight', lavender: 'Lavender', image: 'Blurred image', custom: 'Solid color',
};

/* ───────────────────────── Markup ───────────────────────── */

const slider = (prefix: string) => (f: Field<string>) =>
  `<label class="range" for="${prefix}-${f.key}"><span>${f.label}</span><output id="${prefix}-${f.key}-value"></output></label>` +
  `<input id="${prefix}-${f.key}" type="range" min="${f.min}" max="${f.max}" step="${f.step}">`;

document.querySelector('#app')!.innerHTML = `
<header>
  <a class="brand" href="/" aria-label="yellowpen home"><img src="/favicon.svg" width="30" height="30" alt="">yellowpen</a>
  <div class="header-actions">
    <button id="cancel-export" hidden>Cancel</button>
    <button id="export" class="primary header-export" disabled>
      <svg class="rocket" viewBox="0 0 24 24" aria-hidden="true">
        <path class="flame" d="M10 16.4h4l-.7 2.8L12 22.4l-1.3-3.2z"/>
        <path d="M7.6 12.2 4.8 15.6v2.6l2.8-1.7zM16.4 12.2l2.8 3.4v2.6l-2.8-1.7z" fill="currentColor" opacity=".75"/>
        <path d="M12 1.6c3 2.3 4.6 5.8 4.6 9.8v5.2H7.4v-5.2c0-4 1.6-7.5 4.6-9.8z" fill="currentColor"/>
        <circle class="window" cx="12" cy="9.4" r="1.9"/>
      </svg>
      <span id="export-label">Export</span><span class="spec">4K · 60 FPS</span>
    </button>
  </div>
</header>
<main><div class="workspace">
<aside>
  <section class="panel">
    <label class="drop" id="drop" tabindex="0">
      <span class="plus">＋</span><strong>Drop a screenshot</strong><span>or click to browse · PNG / JPG</span>
      <input id="file" type="file" accept="image/png,image/jpeg,.yellowpen" hidden>
    </label>
    <div class="pair"><button id="paste-image">Paste image</button><button id="type-text">Type text</button></div>
    <div id="ocr-progress" class="inline-status" hidden><span id="ocr-status">Reading text…</span><button id="cancel-ocr" class="link">Cancel</button></div>
    <button id="extract-text" class="link" hidden>Extract this screenshot's text instead</button>
    <button id="open" class="link">Open saved project</button>
    <input id="project-file" type="file" accept=".yellowpen" hidden>
  </section>
  <section class="panel">
    <label class="setting" id="preset-row">Style<select id="template-picker"></select></label>
    <div class="effects" role="group" aria-label="Highlight effect">
      ${EFFECTS.map(e => `<button type="button" data-effect="${e.effect}" aria-pressed="false">${e.label}</button>`).join('')}
    </div>
    <label class="setting" id="ink-row">Ink color<input id="ink" type="color"></label>
  </section>
  <details class="panel" open><summary>Timing</summary>
    ${TIMING.map(slider('t')).join('')}
    <small>The highlight stays on screen after it draws.</small>
  </details>
  <details class="panel" id="ink-panel"><summary>Ink</summary>
    ${INK.map(slider('t')).join('')}
    <div class="text-only">${slider('t')(FADE)}</div>
  </details>
  <details class="panel text-only"><summary>Text &amp; layout</summary>
    <label class="setting">Typeface<select id="font"><option value="sans">Clean sans</option><option value="serif">Editorial serif</option></select></label>
    ${LAYOUT.map(slider('t')).join('')}
  </details>
  <details class="panel text-only"><summary>Branding &amp; templates</summary>
    <label class="field">Source credit<input id="source" maxlength="200" placeholder="Source: publication / article"></label>
    <label class="field">Website or media name<input id="website" maxlength="100" placeholder="example.com"></label>
    <div class="pair"><label class="button" id="logo-drop" tabindex="0">Upload logo<input id="logo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><button id="clear-logo" disabled>Remove logo</button></div>
    <label class="field">Template name<input id="template-name" maxlength="60" placeholder="My house style"></label>
    <button id="save-template">Save as template</button>
    <small>Templates are kept in this browser and include layout, ink, source and logo.</small>
  </details>
  <details class="panel image-only" open><summary>Backdrop</summary>
    <div class="swatches">${Object.entries(BACKDROPS).map(([key, name]) => `<button data-backdrop="${key}" class="swatch ${key}" aria-pressed="false"><span>${name}</span></button>`).join('')}</div>
    <label class="setting" id="backdrop-color-row">Color<input id="backdrop-color" type="color"></label>
    ${BACKDROP.map(slider('b')).join('')}
  </details>
</aside>
<section class="editor">
  <div class="toolbar">
    <span id="stage"></span>
    <button id="select-all">Select all</button>
    <button id="undo-region">Undo box</button>
    <button id="clear-regions">Clear boxes</button>
    <button id="back">← Select other words</button>
  </div>
  <div id="paper"><div id="sheet" tabindex="0" aria-label="Document text. Select the words to highlight."></div></div>
  <textarea id="text" aria-label="Document text" maxlength="12000" spellcheck="true"></textarea>
  <canvas id="preview" aria-label="Video preview"></canvas>
  <div class="actions">
    <span id="selection"></span>
    <button id="save" class="link">Save project</button>
    <button id="play">Replay ↺</button>
    <button id="animate" class="primary">Animate ↗</button>
    <button id="apply" class="primary">Use this text ↗</button>
  </div>
  <div class="footer-line"><div id="status" role="status" aria-live="polite"></div><div id="shortcuts" aria-hidden="true"></div></div>
</section>
</div></main>
<dialog id="image-choice">
  <h2>Use your screenshot</h2>
  <p>Keep the original screenshot, or turn its words into clean, selectable text.</p>
  <img id="import-thumbnail" alt="Screenshot to import">
  <div class="pair">
    <button id="use-original" class="primary">Use as-is<span>Draw boxes on the original</span></button>
    <button id="use-ocr">Extract text<span>OCR, then select words</span></button>
  </div>
  <button id="dismiss-import" class="link">Cancel</button>
</dialog>
<div id="effect-preview" role="tooltip" hidden><canvas id="effect-canvas" width="640" height="360"></canvas><span id="effect-caption"></span></div>`;

/* ───────────────────────── DOM helpers ───────────────────────── */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const field = (id: string) => $<HTMLInputElement>(id);
const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const sheet = $('sheet'), editorInput = $<HTMLTextAreaElement>('text'), canvas = $<HTMLCanvasElement>('preview');
const picker = $<HTMLSelectElement>('template-picker'), importDialog = $<HTMLDialogElement>('image-choice');
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError';
function status(text: string) { $('status').textContent = text; }
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ───────────────────────── State ───────────────────────── */

let template: TextTemplate = structuredClone(presets.Classic);
let backdrop: Backdrop = backdropSchema.parse({});
let text = SAMPLE, start = 0, end = 0;
let view: View = 'select';
/** Set when working on an original screenshot instead of reconstructed text. */
let image: { blob: Blob; width: number; height: number } | undefined;
let regions: Region[] = [];

let result: { project: Project; image: Blob } | undefined;
let renderer: Renderer | undefined, bitmap: ImageBitmap | undefined, raf = 0;
// Preview builds: `revision` invalidates in-flight work; only one compose runs at a time.
let revision = 0, previewTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing = false, building = false, rebuild = false, replayNext = false, previewError = false;
// Independent jobs: changing a setting never cancels OCR, export or a file load.
let ocrJob: AbortController | undefined, exportJob: AbortController | undefined, loadToken = 0;

const hasSelection = () => end > start && text.slice(start, end).trim().length > 0;

/* ───────────────────────── View ───────────────────────── */

/** The single place that decides what is visible and enabled. */
function syncView() {
  const preview = view === 'preview', exporting = !!exportJob, inkless = template.effect === 'spotlight';
  document.body.classList.toggle('image-mode', !!image);
  $('paper').hidden = view !== 'select';
  editorInput.hidden = view !== 'edit';
  canvas.hidden = !preview;
  canvas.classList.toggle('drawable', !!image);

  button('select-all').hidden = view !== 'select';
  button('back').hidden = !preview || !!image;
  button('undo-region').hidden = button('clear-regions').hidden = !image;
  button('undo-region').disabled = button('clear-regions').disabled = !regions.length;
  button('animate').hidden = view !== 'select';
  button('animate').disabled = !hasSelection();
  button('apply').hidden = view !== 'edit';
  button('play').hidden = !preview || (!!image && !regions.length);
  button('play').disabled = refreshing;
  button('save').hidden = !preview;
  button('save').disabled = refreshing || !result;
  button('export').disabled = !preview || refreshing || exporting || !result;
  button('export').title = preview ? 'Download a 3840 × 2160, 60 FPS MP4' : 'Animate your selection first';
  button('cancel-export').hidden = !exporting;
  button('extract-text').hidden = !image || !!ocrJob;
  button('type-text').textContent = image ? 'Use text instead' : view === 'edit' ? 'Editing text' : 'Edit text';
  button('type-text').disabled = view === 'edit';

  $('preset-row').hidden = !!image;
  $('ink-row').hidden = inkless;
  button('clear-logo').disabled = !template.logo;
  for (const b of all<HTMLButtonElement>('[data-effect]')) {
    b.setAttribute('aria-pressed', String(b.dataset.effect === template.effect));
    b.hidden = !!image && b.dataset.effect === 'spotlight';
  }

  $('stage').textContent = image ? (regions.length ? 'DRAG TO ADD ANOTHER BOX' : 'DRAG A BOX OVER WHAT MATTERS')
    : view === 'select' ? 'SELECT THE WORDS THAT MATTER' : view === 'edit' ? 'CHECK THE WORDS · LINE BREAKS ARE KEPT' : 'PREVIEW · 4K / 60 FPS';
  $('selection').textContent = image ? (regions.length ? `${regions.length} box${regions.length === 1 ? '' : 'es'} · they draw in order` : 'Drag on the preview to highlight an area.')
    : view === 'edit' ? 'Fix any OCR mistakes, then use this text.'
    : hasSelection() ? `“${text.slice(start, end).replace(/\s+/g, ' ').slice(0, 90)}${end - start > 90 ? '…' : ''}”` : 'Drag across a phrase in the document.';
  $('shortcuts').textContent = (image ? [`Drag to add a box`, `${MOD} Z undo`, regions.length ? 'Space replay' : '']
    : view === 'select' ? [`${MOD} A select all`, `${MOD} ↵ animate`]
    : view === 'edit' ? [`${MOD} ↵ use this text`]
    : ['Space replay', 'Esc back', `${MOD} S save`]).filter(Boolean).join('  ·  ');
}

/** Cancels pending preview work. Call before leaving the preview or replacing the document. */
function invalidate() {
  revision++; clearTimeout(previewTimer); cancelAnimationFrame(raf);
  refreshing = false; replayNext = false; rebuild = false;
}

function enterSelect() {
  invalidate(); view = 'select';
  sheet.textContent = text; applyTextLayout(); showSelection(); syncView();
}
function enterEdit() {
  ocrJob?.abort(); invalidate();
  if (image) leaveImage();
  view = 'edit'; editorInput.value = text; syncView(); editorInput.focus();
}
function useText(value: string) {
  leaveImage(); text = value; start = end = 0; dropPreview(); enterSelect();
}
function applyEditedText() {
  if (!editorInput.value.trim()) { status('Add some text first.'); return; }
  useText(normalizeWhitespace(editorInput.value)); status('Now select the words you want to highlight.');
}
function leaveImage() { image = undefined; regions = []; }
function dropPreview() { result = undefined; renderer?.dispose(); renderer = undefined; bitmap?.close(); bitmap = undefined; }

/* ───────────────────────── Text selection ───────────────────────── */

function readSelection() {
  if (view !== 'select') return;
  const sel = getSelection();
  if (!sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!sheet.contains(range.startContainer) || !sheet.contains(range.endContainer)) return;
  const before = range.cloneRange(); before.selectNodeContents(sheet); before.setEnd(range.startContainer, range.startOffset);
  start = before.toString().length; end = start + range.toString().length;
  syncView();
}
/** Mirrors the stored offsets as a visible DOM selection (select all, restored projects). */
function showSelection() {
  const node = sheet.firstChild;
  if (!node || end <= start || end > text.length) return;
  const range = document.createRange(); range.setStart(node, start); range.setEnd(node, end);
  getSelection()?.removeAllRanges(); getSelection()?.addRange(range);
}
function selectAll() { start = 0; end = text.length; showSelection(); syncView(); }
document.addEventListener('selectionchange', readSelection);

/** The selectable sheet is a scaled copy of the 1920-wide video layout. */
function applyTextLayout() {
  const paper = $('paper'), width = paper.clientWidth;
  if (!width) return;
  const scale = width / 1920;
  paper.style.padding = `${template.verticalPadding * scale}px ${template.padding * scale}px`;
  sheet.style.fontSize = `${template.fontSize * scale}px`;
  sheet.style.lineHeight = String(template.lineSpacing);
  sheet.style.width = `${template.textWidth}%`;
  sheet.style.fontFamily = template.font === 'serif' ? 'Georgia, serif' : 'Arial, sans-serif';
}
new ResizeObserver(applyTextLayout).observe($('paper'));

/* ───────────────────────── Preview ───────────────────────── */

function requestPreview(replay = false) {
  invalidate();
  refreshing = true; replayNext = replay;
  syncView();
  previewTimer = setTimeout(() => void buildPreview(), replay ? 0 : 120);
}

function screenshotShot(shot: NonNullable<typeof image>) {
  const project = createProject(shot.width, shot.height);
  project.output = { ...OUTPUT }; project.camera.enabled = false; project.duration = template.videoDuration;
  project.screenshotDocument = structuredClone(backdrop);
  const beat = project.beats[0];
  if (regions.length) {
    const timing = textTiming(project.duration, template.highlightDuration);
    project.screenshotHighlights = true; beat.regions = structuredClone(regions);
    Object.assign(beat, { start: timing.start, reveal: timing.reveal, hold: timing.hold });
    beat.style = highlightStyle(template, { fade: false, underlineThickness: 1 });
  } else Object.assign(beat, { start: 0, reveal: 0.1, hold: project.duration - 0.1 });
  return { project: parseProject(project), image: shot.blob };
}

async function buildPreview() {
  if (!refreshing) return; // nothing requested, or the request was cancelled
  if (building) { rebuild = true; return; }
  building = true;
  const version = revision;
  try {
    const built = image ? screenshotShot(image)
      : await composeText({ text, start, end, fontSize: template.fontSize, font: template.font, template: structuredClone(template) });
    if (version !== revision) return;
    const decoded = await createImageBitmap(built.image);
    if (version !== revision) { decoded.close(); return; }
    renderer?.dispose(); bitmap?.close();
    bitmap = decoded; result = built;
    canvas.width = built.project.output.width; canvas.height = built.project.output.height;
    renderer = new Renderer(built.project, decoded, canvas);
    const replay = replayNext && !exportJob;
    view = 'preview'; refreshing = false; replayNext = false;
    syncView();
    if (replay) play(); else showFinalFrame();
    if (previewError) { previewError = false; status(''); }
    saveLocal(built.project, built.image).catch(() => { if (version === revision) status('Local autosave is unavailable. Use Save project to keep your work.'); });
  } catch (error) {
    if (version !== revision) return;
    refreshing = false;
    if (view === 'preview') result = undefined; // never export settings the preview could not show
    previewError = true; syncView(); status(message(error));
  } finally {
    building = false;
    if (rebuild) { rebuild = false; void buildPreview(); }
  }
}

function play() {
  if (!renderer || !result) return;
  cancelAnimationFrame(raf);
  const r = renderer, fps = result.project.output.fps, last = frameCount(result.project) - 1, begun = performance.now();
  const tick = (now: number) => {
    if (renderer !== r) return;
    const frame = Math.min(last, Math.floor((now - begun) * fps / 1000));
    r.render(frame);
    if (frame < last) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function showFinalFrame() { if (renderer && result) renderer.render(frameCount(result.project) - 1); }

/** Settings changed: refresh the open preview, or just restyle the selectable sheet. */
function changed() {
  syncControls();
  if (view === 'preview' || image) requestPreview();
}

/**
 * Live path for changes that leave the composed source image untouched (ink, timing,
 * backdrop, source/website labels): restyle the current renderer and redraw next frame.
 * Anything else, or a full rebuild already under way, falls back to requestPreview().
 */
let liveFrame = 0, autosaveTimer: ReturnType<typeof setTimeout> | undefined;
function live() {
  syncControls();
  if (view !== 'preview' && !image) return; // the selectable sheet has nothing to restyle
  if (!renderer || !result || !bitmap || refreshing) { requestPreview(); return; }
  cancelAnimationFrame(liveFrame);
  liveFrame = requestAnimationFrame(applyLive);
}
function applyLive() {
  if (!renderer || !result || !bitmap || refreshing) return;
  let next: Project;
  try {
    if (image) next = screenshotShot(image).project;
    else {
      const doc = result.project.textDocument, used = doc?.template;
      // Effect and logo change the composed image (underline strokes, embedded logo).
      if (!doc || !used || used.effect !== template.effect || used.logo !== template.logo) { requestPreview(); return; }
      const p = structuredClone(result.project), t = textTiming(template.videoDuration, template.highlightDuration);
      p.duration = t.duration; Object.assign(p.beats[0], { start: t.start, reveal: t.reveal, hold: t.hold });
      p.beats[0].style = highlightStyle(template, { fade: true, underlineThickness: 0.4 });
      p.textDocument = { ...doc, template: structuredClone(template) };
      next = parseProject(p);
    }
  } catch (error) { status(message(error)); return; }
  cancelAnimationFrame(raf);
  if (renderer.canUpdate(next)) renderer.update(next);
  else { renderer.dispose(); renderer = new Renderer(next, bitmap, canvas); }
  result = { project: next, image: result.image };
  showFinalFrame();
  clearTimeout(autosaveTimer);
  const saved = result;
  autosaveTimer = setTimeout(() => { saveLocal(saved.project, saved.image).catch(() => {}); }, 600);
}

/* ───────────────────────── Controls ───────────────────────── */

const templateFields = [...TIMING, ...INK, FADE, ...LAYOUT];
const comparable = (t: TextTemplate) => { const { name: _n, videoDuration: _v, highlightDuration: _h, ...rest } = t; return JSON.stringify(rest, Object.keys(rest).sort()); };

function fillPicker() {
  picker.replaceChildren();
  for (const name of Object.keys(presets)) picker.add(new Option(name, `builtin:${name}`));
  for (const saved of readTemplates()) picker.add(new Option(saved.name, `saved:${saved.name}`));
  const custom = new Option('Custom', 'custom'); custom.disabled = true; picker.add(custom);
}
function syncPicker() {
  const key = comparable(template);
  const builtin = Object.keys(presets).find(name => comparable(presets[name]) === key);
  const saved = readTemplates().find(t => comparable(t) === key);
  picker.value = builtin ? `builtin:${builtin}` : saved ? `saved:${saved.name}` : 'custom';
}
/** Writes state into every control. Cheap, so it runs after any change. */
function syncControls() {
  const maxDraw = Math.round((template.videoDuration - 0.1) * 10) / 10;
  template.highlightDuration = Math.min(template.highlightDuration, maxDraw);
  field('t-highlightDuration').max = String(Math.min(18, maxDraw));
  for (const f of templateFields) { field(`t-${f.key}`).value = String(template[f.key]); $(`t-${f.key}-value`).textContent = f.format(template[f.key]); }
  for (const f of BACKDROP) { field(`b-${f.key}`).value = String(backdrop[f.key]); $(`b-${f.key}-value`).textContent = f.format(backdrop[f.key]); }
  field('b-blur').disabled = backdrop.preset !== 'image';
  field('ink').value = template.color;
  field('source').value = template.source;
  field('website').value = template.website;
  $<HTMLSelectElement>('font').value = template.font;
  field('backdrop-color').value = backdrop.color;
  $('backdrop-color-row').hidden = backdrop.preset !== 'custom';
  for (const b of all<HTMLButtonElement>('[data-backdrop]')) b.setAttribute('aria-pressed', String(b.dataset.backdrop === backdrop.preset));
  syncPicker(); applyTextLayout(); syncView();
}

function withEffect(t: TextTemplate, effect: Effect): TextTemplate {
  if (effect === t.effect) return { ...t };
  const before = EFFECT_DEFAULTS[t.effect], after = EFFECT_DEFAULTS[effect];
  return { ...t, effect,
    color: t.color.toUpperCase() === before.color ? after.color : t.color,
    opacity: t.opacity === before.opacity ? after.opacity : t.opacity,
    roughness: t.roughness === before.roughness ? after.roughness : t.roughness };
}
/** Black block once ignored color and stored the underline red; show those as black. */
function migrate(t: TextTemplate): TextTemplate {
  return t.effect === 'invert' && t.color.toUpperCase() === '#D92127' ? { ...t, color: '#000000' } : t;
}
/** Applying a style keeps the user's timing: timing belongs to the shot, not the look. */
function applyTemplate(chosen: TextTemplate) {
  template = migrate({ ...structuredClone(chosen), videoDuration: template.videoDuration, highlightDuration: template.highlightDuration });
  if (image && template.effect === 'spotlight') template = withEffect(template, 'marker');
}

const liveKeys = new Set<NumKey>([...TIMING, ...INK, FADE].map(f => f.key));
for (const f of templateFields) field(`t-${f.key}`).addEventListener('input', () => { template[f.key] = field(`t-${f.key}`).valueAsNumber; if (liveKeys.has(f.key)) live(); else changed(); });
for (const f of BACKDROP) field(`b-${f.key}`).addEventListener('input', () => { backdrop[f.key] = field(`b-${f.key}`).valueAsNumber; live(); });
field('ink').addEventListener('input', () => { template.color = field('ink').value.toUpperCase(); live(); });
field('backdrop-color').addEventListener('input', () => { backdrop.color = field('backdrop-color').value; live(); });
for (const key of ['source', 'website'] as const) field(key).addEventListener('input', () => { template[key] = field(key).value; live(); });
$<HTMLSelectElement>('font').addEventListener('change', () => { template.font = $<HTMLSelectElement>('font').value as TextTemplate['font']; changed(); });
for (const b of all<HTMLButtonElement>('[data-backdrop]')) b.addEventListener('click', () => { backdrop.preset = b.dataset.backdrop as Backdrop['preset']; live(); });
picker.addEventListener('change', () => {
  const value = picker.value;
  const chosen = value.startsWith('builtin:') ? presets[value.slice(8)] : readTemplates().find(t => t.name === value.slice(6));
  if (chosen) { applyTemplate(chosen); changed(); }
});
button('save-template').addEventListener('click', () => {
  try {
    const name = field('template-name').value.trim();
    if (!name) throw new Error('Give your template a name first.');
    template = { ...template, name }; saveTemplate(template); fillPicker(); syncPicker();
    status(`Saved “${name}” in this browser.`);
  } catch (error) { status(message(error)); }
});

let logoToken = 0;
async function setLogo(file: Blob) {
  const token = ++logoToken;
  try { const data = await logoData(file); if (token !== logoToken) return; template.logo = data; changed(); status('Logo added.'); }
  catch (error) { status(message(error)); }
}
field('logo-file').addEventListener('change', () => { const f = field('logo-file').files?.[0]; if (f) void setLogo(f); field('logo-file').value = ''; });
$('logo-drop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); field('logo-file').click(); } });
$('logo-drop').addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); resetDrag(); const f = e.dataTransfer?.files[0]; if (f) void setLogo(f); });
button('clear-logo').addEventListener('click', () => { logoToken++; delete template.logo; changed(); });

/* ───────────────────────── Effect buttons + hover demo ───────────────────────── */

let demoToken = 0, demoRaf = 0, demoRenderer: Renderer | undefined, demoImage: ImageBitmap | undefined;
let hovered: HTMLButtonElement | undefined, keyboardUser = false, pointer = { x: 0, y: 0 };
const tooltip = $('effect-preview'), demoCanvas = $<HTMLCanvasElement>('effect-canvas');

function hideDemo() {
  demoToken++; cancelAnimationFrame(demoRaf); tooltip.hidden = true;
  demoRenderer?.dispose(); demoRenderer = undefined; demoImage?.close(); demoImage = undefined;
}
function placeDemo(x: number, y: number) {
  const w = Math.min(280, innerWidth - 24), h = w * 9 / 16 + 30;
  tooltip.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, x - w / 2))}px`;
  tooltip.style.top = `${Math.max(12, y - h - 16)}px`;
}
async function showDemo(b: HTMLButtonElement, x: number, y: number) {
  hideDemo();
  const token = demoToken; placeDemo(x, y);
  try {
    const effect = b.dataset.effect as Effect;
    const firstLine = text.indexOf('\n') > 0 ? text.indexOf('\n') : text.length;
    const [a, z] = hasSelection() ? [start, end] : [0, Math.min(firstLine, 80)];
    const built = await composeText({ text, start: a, end: z, font: template.font, fontSize: template.fontSize, template: withEffect(template, effect) }, true);
    const decoded = await createImageBitmap(built.image);
    if (token !== demoToken) { decoded.close(); return; }
    demoImage = decoded; demoRenderer = new Renderer(built.project, decoded, demoCanvas);
    $('effect-caption').textContent = `${b.textContent} preview`; tooltip.hidden = false;
    const p = built.project, beat = p.beats[0], fps = p.output.fps;
    const first = beat.start * fps, last = Math.min(frameCount(p) - 1, Math.ceil((beat.start + beat.reveal) * fps));
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, begun = performance.now(), r = demoRenderer;
    const tick = (now: number) => {
      if (token !== demoToken) return;
      const frame = still ? last : Math.min(last, Math.floor(first + (now - begun) * fps / 1000));
      r.render(frame);
      if (frame < last) demoRaf = requestAnimationFrame(tick);
    };
    tick(begun);
  } catch { if (token === demoToken) hideDemo(); }
}
function dismissDemo() { hovered = undefined; hideDemo(); }

document.addEventListener('pointerdown', () => { keyboardUser = false; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Tab') keyboardUser = true; }, true);
for (const b of all<HTMLButtonElement>('[data-effect]')) {
  b.addEventListener('click', () => {
    template = withEffect(template, b.dataset.effect as Effect); changed();
    if (hovered === b && !image) void showDemo(b, pointer.x, pointer.y);
  });
  b.addEventListener('pointerenter', e => { if (e.pointerType === 'touch' || image) return; hovered = b; pointer = { x: e.clientX, y: e.clientY }; void showDemo(b, pointer.x, pointer.y); });
  b.addEventListener('pointermove', e => { if (hovered !== b) return; pointer = { x: e.clientX, y: e.clientY }; placeDemo(pointer.x, pointer.y); });
  b.addEventListener('pointerleave', () => { if (hovered === b) dismissDemo(); });
  // Mouse clicks focus the button too; only keyboard focus should open a button-anchored demo.
  b.addEventListener('focus', () => { if (!keyboardUser || image) return; const r = b.getBoundingClientRect(); void showDemo(b, r.x + r.width / 2, r.y); });
  b.addEventListener('blur', () => { if (!hovered) hideDemo(); });
}
addEventListener('scroll', dismissDemo, { passive: true, capture: true });
addEventListener('resize', dismissDemo);
addEventListener('blur', dismissDemo);

/* ───────────────────────── Screenshot boxes ───────────────────────── */

let dragStart: { x: number; y: number } | undefined, dragPointer = 0;

/** Pointer → source-image pixels, accounting for object-fit letterboxing and the backdrop inset. */
function imagePoint(e: PointerEvent) {
  const shot = image!, box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / OUTPUT.width, box.height / OUTPUT.height);
  const ox = box.left + (box.width - OUTPUT.width * scale) / 2, oy = box.top + (box.height - OUTPUT.height * scale) / 2;
  const r = screenshotRect(shot.width, shot.height, OUTPUT.width, OUTPUT.height, backdrop.distance);
  return { x: ((e.clientX - ox) / scale - r.x) * shot.width / r.width, y: ((e.clientY - oy) / scale - r.y) * shot.height / r.height };
}
function dragRegion(e: PointerEvent): Region {
  const shot = image!, p = imagePoint(e), a = dragStart!;
  const x = Math.max(0, Math.min(shot.width, p.x)), y = Math.max(0, Math.min(shot.height, p.y));
  return { x: Math.min(a.x, x), y: Math.min(a.y, y), width: Math.abs(x - a.x), height: Math.abs(y - a.y) };
}
function endDrag() {
  if (!dragStart) return;
  dragStart = undefined;
  if (canvas.hasPointerCapture(dragPointer)) canvas.releasePointerCapture(dragPointer);
  showFinalFrame();
}
canvas.addEventListener('pointerdown', e => {
  if (!image || !renderer || e.button !== 0) return;
  const p = imagePoint(e);
  if (p.x < 0 || p.y < 0 || p.x > image.width || p.y > image.height) return;
  if (regions.length >= MAX_REGIONS) { status(`You can use up to ${MAX_REGIONS} boxes.`); return; }
  e.preventDefault(); cancelAnimationFrame(raf);
  dragStart = p; dragPointer = e.pointerId; canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!dragStart || !image || !renderer || !result) return;
  showFinalFrame();
  const region = dragRegion(e), r = screenshotRect(image.width, image.height, canvas.width, canvas.height, backdrop.distance), s = r.width / image.width;
  const c = canvas.getContext('2d')!;
  c.save(); c.strokeStyle = '#2563eb'; c.lineWidth = 6; c.setLineDash([18, 12]);
  c.strokeRect(r.x + region.x * s, r.y + region.y * s, region.width * s, region.height * s); c.restore();
});
canvas.addEventListener('pointerup', e => {
  if (!dragStart) return;
  const region = dragRegion(e);
  endDrag();
  if (region.width < 2 || region.height < 2) { status('Drag a larger box to highlight an area.'); return; }
  regions.push(region); status(''); requestPreview(true);
});
canvas.addEventListener('pointercancel', endDrag);
function undoRegion() { if (regions.pop()) requestPreview(); }
button('undo-region').addEventListener('click', undoRegion);
button('clear-regions').addEventListener('click', () => { regions = []; requestPreview(); });

/* ───────────────────────── Sources: images, OCR, projects ───────────────────────── */

let incoming: { blob: Blob; url: string } | undefined;
function closeImport() {
  if (importDialog.open) importDialog.close();
  if (incoming) URL.revokeObjectURL(incoming.url);
  incoming = undefined;
}
async function offerImage(blob: Blob) {
  try {
    (await decodeImage(blob)).close();
    closeImport();
    incoming = { blob, url: URL.createObjectURL(blob) };
    $<HTMLImageElement>('import-thumbnail').src = incoming.url;
    importDialog.showModal();
  } catch (error) { status(message(error)); }
}
async function useScreenshot(blob: Blob, keep: Region[] = []) {
  ocrJob?.abort();
  const token = ++loadToken;
  try {
    const decoded = await decodeImage(blob);
    const { width, height } = decoded; decoded.close();
    if (token !== loadToken) return;
    image = { blob, width, height }; regions = keep;
    if (template.effect === 'spotlight') template = withEffect(template, 'marker');
    dropPreview(); syncControls(); requestPreview(true);
    status(keep.length ? '' : 'Drag a box over the words or area to highlight.');
  } catch (error) { status(message(error)); }
}
async function readImage(blob: Blob) {
  ocrJob?.abort();
  const job = ocrJob = new AbortController();
  $('ocr-progress').hidden = false; $('ocr-status').textContent = 'Reading text in your browser…'; syncView();
  try {
    const found = await recognizeImage(blob, job.signal, note => { if (ocrJob === job) $('ocr-status').textContent = note; });
    if (ocrJob !== job) return;
    ocrJob = undefined; $('ocr-progress').hidden = true;
    useText(found.text); enterEdit();
    status('Text extracted. Check the wording and reading order, then use this text.');
  } catch (error) {
    if (ocrJob === job || isAbort(error)) status(isAbort(error) ? 'Reading cancelled.' : message(error));
  } finally {
    if (ocrJob === job) { ocrJob = undefined; $('ocr-progress').hidden = true; syncView(); }
  }
}
async function restore(saved: { project: Project; image: Blob }, note: string) {
  const p = saved.project, doc = p.textDocument;
  if (p.screenshotDocument) {
    backdrop = backdropSchema.parse(p.screenshotDocument);
    template.videoDuration = p.duration;
    if (p.screenshotHighlights) {
      const s = p.beats[0].style;
      Object.assign(template, { effect: s.effect, color: s.effect === 'invert' && s.color.toUpperCase() === '#D92127' ? '#000000' : s.color, opacity: s.opacity, radius: s.radius, roughness: s.texture === 'solid' ? 0 : s.textureStrength, distortion: s.displacement, highlightDuration: p.beats[0].reveal });
    }
    await useScreenshot(saved.image, p.screenshotHighlights ? structuredClone(p.beats[0].regions) : []);
  } else if (doc) {
    template = migrate(templateSchema.parse({ ...doc.template, font: doc.font, fontSize: doc.fontSize }));
    syncControls(); useText(doc.text); start = doc.start; end = doc.end; enterSelect();
  } else throw new Error('This project was made in the screenshot lab. Open it at /lab.html.');
  status(note);
}
async function openProject(file: Blob) {
  ocrJob?.abort();
  const token = ++loadToken;
  try { const saved = await unpackProject(file); if (token === loadToken) await restore(saved, 'Project opened.'); }
  catch (error) { status(message(error)); }
}
function openFile(file: File) {
  if (/\.(yellowpen|zip)$/i.test(file.name)) void openProject(file); else void offerImage(file);
}

field('file').addEventListener('change', () => { const f = field('file').files?.[0]; if (f) openFile(f); field('file').value = ''; });
field('project-file').addEventListener('change', () => { const f = field('project-file').files?.[0]; if (f) void openProject(f); field('project-file').value = ''; });
$('drop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); field('file').click(); } });
button('open').addEventListener('click', () => field('project-file').click());
button('type-text').addEventListener('click', enterEdit);
button('apply').addEventListener('click', applyEditedText);
button('animate').addEventListener('click', () => { if (hasSelection()) requestPreview(true); });
button('select-all').addEventListener('click', selectAll);
button('back').addEventListener('click', enterSelect);
button('play').addEventListener('click', play);
button('cancel-ocr').addEventListener('click', () => ocrJob?.abort());
button('extract-text').addEventListener('click', () => { if (image) void readImage(image.blob); });
button('use-original').addEventListener('click', () => { const blob = incoming?.blob; closeImport(); if (blob) void useScreenshot(blob); });
button('use-ocr').addEventListener('click', () => { const blob = incoming?.blob; closeImport(); if (blob) void readImage(blob); });
button('dismiss-import').addEventListener('click', closeImport);
importDialog.addEventListener('close', closeImport);

button('paste-image').addEventListener('click', async () => {
  const b = button('paste-image'); b.disabled = true;
  try {
    if (!navigator.clipboard?.read) throw new Error(`Press ${MOD} V to paste a screenshot, or drop an image here.`);
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => t === 'image/png' || t === 'image/jpeg');
      if (type) { await offerImage(await item.getType(type)); return; }
    }
    status('No image on the clipboard. Copy a screenshot first.');
  } catch (error) {
    status(error instanceof Error && error.name === 'NotAllowedError' ? `Clipboard access was blocked. Press ${MOD} V or drop your screenshot.` : message(error));
  } finally { b.disabled = false; }
});
addEventListener('paste', e => {
  const file = [...(e.clipboardData?.items ?? [])].find(i => i.type === 'image/png' || i.type === 'image/jpeg')?.getAsFile();
  if (file) { e.preventDefault(); void offerImage(file); }
});

// A counter avoids flicker: dragleave fires every time the pointer crosses a child element.
let dragDepth = 0;
function resetDrag() { dragDepth = 0; $('drop').classList.remove('dragging'); }
addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('drop').classList.add('dragging'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) resetDrag(); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); resetDrag(); const f = e.dataTransfer?.files[0]; if (f) openFile(f); });

/* ───────────────────────── Save + export ───────────────────────── */

async function saveProject() {
  if (!result || refreshing) return;
  try { download(await packProject(result.project, result.image), 'yellowpen-project.yellowpen'); status('Project saved. Open it later to keep editing.'); }
  catch (error) { status(message(error)); }
}
let exportLabelTimer: ReturnType<typeof setTimeout> | undefined;
async function exportVideo() {
  if (!result || refreshing || exportJob) return;
  cancelAnimationFrame(raf); showFinalFrame(); dismissDemo();
  const job = exportJob = new AbortController(), label = $('export-label');
  const exportButton = button('export');
  clearTimeout(exportLabelTimer); label.textContent = 'Preparing…'; status('');
  exportButton.classList.remove('launch'); exportButton.classList.add('exporting'); exportButton.style.setProperty('--p', '0');
  syncView();
  let finished = 'Export';
  try {
    const blob = await exportInWorker(result.project, result.image, {
      signal: job.signal,
      onProgress: p => {
        // The rocket grows as the export advances (see .rocket in style.css).
        exportButton.style.setProperty('--p', String(p.phase === 'probing' ? 0.03 : p.phase === 'finalizing' ? 1 : p.completed / p.total * 0.95));
        const done = p.phase === 'rendering' ? `${Math.round(p.completed / p.total * 100)}%` : p.phase === 'finalizing' ? '99%' : '0%';
        label.textContent = p.phase === 'probing' ? 'Preparing…' : p.phase === 'finalizing' ? 'Finishing…' : `Exporting ${done}`;
      },
    });
    download(blob, `yellowpen-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.mp4`);
    finished = 'Downloaded ✓'; exportButton.classList.add('launch');
  } catch (error) {
    // Progress lives in the header; only a real failure is explained below the preview.
    if (isAbort(error)) finished = 'Cancelled'; else { finished = 'Export failed'; status(message(error)); }
  } finally {
    exportJob = undefined; label.textContent = finished; exportButton.classList.remove('exporting'); exportButton.style.setProperty('--p', '0'); syncView();
    exportLabelTimer = setTimeout(() => { if (!exportJob) { label.textContent = 'Export'; exportButton.classList.remove('launch'); } }, 2500);
  }
}
button('save').addEventListener('click', () => void saveProject());
button('export').addEventListener('click', () => void exportVideo());
button('cancel-export').addEventListener('click', () => exportJob?.abort());

/* ───────────────────────── Keyboard ───────────────────────── */

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || !!t.closest('textarea, select, input:not([type=range]):not([type=color])'));
addEventListener('keydown', e => {
  if (importDialog.open) return;
  const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase(), typing = isTyping(e.target);
  if (e.key === 'Escape') {
    dismissDemo();
    if (dragStart) endDrag();
    else if (view === 'preview' && !image && !typing) enterSelect();
    return;
  }
  if (mod && e.key === 'Enter') {
    e.preventDefault();
    if (view === 'edit') applyEditedText(); else if (view === 'select' && hasSelection()) requestPreview(true);
  } else if (mod && key === 's') {
    e.preventDefault(); void saveProject();
  } else if (mod && key === 'z' && !e.shiftKey && image && !typing) {
    e.preventDefault(); undoRegion();
  } else if (mod && key === 'a' && view === 'select' && !typing) {
    e.preventDefault(); selectAll();
  } else if (e.key === ' ' && view === 'preview' && !typing && !(e.target as HTMLElement).closest?.('button, summary, a, label')) {
    e.preventDefault(); play();
  }
});

/* ───────────────────────── Boot ───────────────────────── */

fillPicker(); syncControls(); enterSelect();
const bootToken = loadToken;
loadLocal().then(saved => {
  if (saved && loadToken === bootToken && view === 'select' && !image) return restore(saved, 'Restored your last project.');
}).catch(() => {});
