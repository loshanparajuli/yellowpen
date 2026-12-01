/**
 * Rebuilds plain text from OCR word boxes so the screenshot's shape survives:
 * leading indentation, wide gaps (tab stops, columns inside a line) and blank lines
 * between paragraphs. Positions become spaces and line breaks, which the editor,
 * selection offsets, renderer and saved projects already preserve exactly.
 */
type Box = { x0: number; y0: number; x1: number; y1: number };
export type OcrWord = { text: string; bbox: Box };
export type OcrLine = { words: OcrWord[]; bbox: Box };
export type OcrBlock = { paragraphs: { lines: OcrLine[] }[]; bbox: Box };

const MAX_INDENT = 60, MAX_GAP = 48, MAX_BLANK_LINES = 2;
/** A space in Arial/Georgia is roughly half an average glyph wide. */
const SPACE_RATIO = 0.5;
const quantile = (values: number[], q: number, fallback: number) => {
  const v = values.filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) * q)] : fallback;
};
const median = (values: number[], fallback: number) => quantile(values, 0.5, fallback);

export function reconstructLayout(blocks: OcrBlock[]): string {
  const lines = blocks.map(block => block.paragraphs.flatMap(p => p.lines)
    .map(line => ({ ...line, words: line.words.filter(w => w.text.trim()) }))
    .filter(line => line.words.length));
  const words = lines.flat().flatMap(line => line.words);
  if (!words.length) return '';

  // Average glyph width turns pixel offsets into a count of spaces.
  const charWidth = median(words.map(w => (w.bbox.x1 - w.bbox.x0) / Array.from(w.text).length), 10);
  const lineHeight = median(lines.flat().map(l => l.bbox.y1 - l.bbox.y0), charWidth * 2);
  // Normal baseline-to-baseline distance; a blank line in the source is one extra pitch.
  // Use a low quantile: in short documents paragraph gaps can outnumber ordinary line steps.
  const steps = lines.flatMap(b => b.slice(1).map((l, i) => l.bbox.y0 - b[i].bbox.y0)).filter(d => d > lineHeight * 0.8);
  const pitch = quantile(steps, 0.2, lineHeight * 1.3);
  const gaps = lines.flat().flatMap(l => l.words.slice(1).map((w, i) => w.bbox.x0 - l.words[i].bbox.x1));
  const wordGap = median(gaps, charWidth * 0.5), space = charWidth * SPACE_RATIO;

  const out: string[] = [];
  lines.forEach(blockLines => {
    if (!blockLines.length) return;
    if (out.length) out.push('');
    // Indent relative to this block, so a second column does not start far to the right.
    const left = Math.min(...blockLines.map(l => l.words[0].bbox.x0));
    blockLines.forEach((line, i) => {
      if (i) {
        const step = line.bbox.y0 - blockLines[i - 1].bbox.y0;
        const blanks = Math.min(MAX_BLANK_LINES, Math.max(0, Math.round(step / pitch) - 1));
        for (let n = 0; n < blanks; n++) out.push('');
      }
      const indent = Math.min(MAX_INDENT, Math.max(0, Math.round((line.words[0].bbox.x0 - left) / space)));
      let text = ' '.repeat(indent) + line.words[0].text;
      for (let w = 1; w < line.words.length; w++) {
        const gap = line.words[w].bbox.x0 - line.words[w - 1].bbox.x1;
        // Ordinary word spacing stays one space; a clearly wider gap keeps its width.
        const spaces = gap > Math.max(wordGap * 2.5, charWidth * 1.5) ? Math.min(MAX_GAP, Math.max(2, Math.round(gap / space))) : 1;
        text += ' '.repeat(spaces) + line.words[w].text;
      }
      out.push(text);
    });
  });
  return out.join('\n').replace(/\n{4,}/g, '\n\n\n');
}

/** Tabs render as one space on canvas but eight in a textarea; fix them to four spaces. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/ /g, ' ');
}
