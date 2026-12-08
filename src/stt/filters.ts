// What Whisper "hears" in silence or noise, learned from internet subtitles, and its loops.
// Ported from PATCH (patch-plogy/windows/PATCH/Transcriptor.cs, Limpiar and SinRepeticiones).
import { words } from './text';

const HALLUCINATIONS = ['subtitulos', 'subtítulos', 'amara.org', 'suscribete', 'suscríbete', 'gracias por ver', '[', '('];
/** Whole transcripts that are almost always noise, whatever the punctuation ("¡Gracias!", "Ok."). */
const ALONE = new Set(['', 'gracias', 'ok', 'bye']);

export function cleanTranscript(text: string): string {
  const t = text.trim();
  const lower = t.toLowerCase();
  if (lower.length < 80 && HALLUCINATIONS.some((h) => lower.includes(h))) return '';
  if (ALONE.has(words(t).join(' '))) return '';
  return withoutRepeats(t);
}

/** Whisper sometimes repeats the same sentence in a loop; keep each distinct sentence once, in order. */
function withoutRepeats(t: string): string {
  const sentences = t.split(/(?<=[.?!])\s+/).filter(Boolean);
  if (sentences.length < 2) return t;
  const seen = new Set<string>();
  const kept = sentences.filter((s) => {
    const k = words(s).join(' ');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return kept.length === sentences.length ? t : kept.join(' ');
}
