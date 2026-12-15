// Dates and times as Pista writes them, in the computer's time zone. Shared by the base (the default title), the
// export to .md (main) and the overlay.

export const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const two = (n: number) => String(n).padStart(2, '0');

/** «11:02» */
export const hhmm = (at: number) => {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** «martes 15 dic» */
export const dayLabel = (at: number) => {
  const d = new Date(at);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** «2026-12-15», for file names. */
export const isoDay = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

/** Seconds as the clock of the bar shows them: «4:05», «1:02:09». */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return (h ? `${h}:${two(m)}` : String(m)) + ':' + two(r);
}

/** Whole minutes of a meeting, at least 1: «3 min». */
export const minutes = (startedAt: number, endedAt: number) => Math.max(1, Math.round((endedAt - startedAt) / 60000));

/** «11:02–11:05 · 3 min» for a meeting that ended. */
export const span = (startedAt: number, endedAt: number) => `${hhmm(startedAt)}–${hhmm(endedAt)} · ${minutes(startedAt, endedAt)} min`;

/** Display names of the models, for people. */
const MODEL_NAMES: Record<string, string> = {
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
};
/** «claude-haiku-5-5» → «Claude Haiku 5.5»; an unknown id stays as it is. */
export const modelName = (id: string) => MODEL_NAMES[id] ?? id;

/** What something cost, in words: «menos de un centavo de dólar» or «0,03 USD». */
export const costLabel = (usd: number) => (usd < 0.01 ? 'menos de un centavo de dólar' : `${usd.toFixed(2).replace('.', ',')} USD`);
