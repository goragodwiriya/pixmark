// What is asked of a text model, and reading what it answers: words for a
// text layer, and a ready-made design filled in from a description. No page
// or document needed here, so all of it can be tested.
//
// A model may answer with anything. Only what is asked for is taken from the
// answer: words, the id of a design that was offered, and a colour.

import { textsOf } from './gallery.js';

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const quoted = (s) => JSON.stringify(String(s));

/** The first complete JSON value that starts with `open` ('{' or '['), or null. */
export function findJson(reply, open = '{') {
  const text = String(reply || ''), shut = open === '{' ? '}' : ']';
  for (let start = text.indexOf(open); start >= 0; start = text.indexOf(open, start + 1)) {
    let depth = 0, inside = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inside) { if (c === '\\') i++; else if (c === '"') inside = false; } else if (c === '"') inside = true;
      else if (c === open) depth++;
      else if (c === shut && --depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return null;
}

const DATES = 'If a day of the week is needed, never work it out yourself: write {weekday:YYYY-MM-DD} (Gregorian date) in its place, for example "{weekday:2027-02-14}", and the app puts the right day there.';

/** {weekday:2027-02-14} → วันอาทิตย์ / Sunday, by the language of the words around it. */
export function fillWeekdays(text) {
  return String(text).replace(/(วัน)?\{weekday:\s*(\d{4})-(\d{2})-(\d{2})\s*\}/g, (_, day, y, m, d) => {
    const thai = !!day || /[\u0E00-\u0E7F]/.test(text);
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    if (date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return thai ? 'วัน…' : '…';
    return thai ? `วัน${['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'][date.getDay()]}`
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()];
  });
}

/** Words fit to be put on a page: plain text without marks for headings, bold or lists. */
function plain(text) {
  return fillWeekdays(text).replace(/\r\n?/g, '\n').replace(/\*\*(.+?)\*\*/g, '$1').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 2000);
}

// ── words for one text ─────────────────────────────────────────────────────

export const WRITE_MODES = ['write', 'shorten', 'polish', 'thai', 'english'];

const JOBS = {
  write: 'Write the text for this place on a card, poster or picture.',
  shorten: 'Make the text clearly shorter and keep its meaning.',
  polish: 'Improve the wording: correct the spelling and make it read well. Keep the meaning, the length and the language.',
  thai: 'Translate the text into natural Thai.',
  english: 'Translate the text into natural English.',
};

export function writePrompt({ mode = 'write', text = '', ask = '', lang = 'th', now = new Date() }) {
  const lines = text ? text.split('\n').length : 0;
  return [
    JOBS[mode] || JOBS.write,
    text ? `The text there now: ${quoted(text)}` : '',
    ask ? `What the user wants: ${quoted(ask)}` : '',
    `Today is ${iso(now)}. Dates in Thai use the Buddhist era (Gregorian year + 543).`,
    '',
    'Give 3 different versions. Rules:',
    '- Words only: no explanations, no markdown, no quotation marks around the text, no emoji unless asked for.',
    mode === 'write' ? `- Language: ${text ? 'that of the text there now' : lang === 'th' ? 'Thai' : 'English'}, unless the user asks for another.` : '',
    lines ? `- It has to fit the same place: about ${lines} line${lines > 1 ? 's' : ''} (break lines with \\n)${mode === 'write' ? ` and not much longer than ${Math.max(20, Math.max(...text.split('\n').map((s) => s.length)))} characters a line, unless the user asks for more` : ''}.`
      : '- Short enough for a card: at most 3 lines, broken with \\n.',
    '- Never make up names, dates, places, prices or phone numbers: where one is needed and not given, write "…". Keep every one that is given exactly.',
    `- ${DATES}`,
    'Answer with a JSON array of 3 strings and nothing else.',
  ].filter((s, i, all) => s || (i && all[i - 1])).join('\n');
}

/** The versions in an answer, each once. */
export function versionsOf(reply) {
  const list = findJson(reply, '[');
  const words = (Array.isArray(list) ? list : []).map((v) => (typeof v === 'string' ? v : typeof v?.text === 'string' ? v.text : ''));
  return [...new Set(words.map(plain).filter(Boolean))].slice(0, 5);
}

// ── a design from a description ────────────────────────────────────────────

/** What a model needs to know of a design to choose it and fill it in. */
function describe(design, name, lang, now) {
  const slots = design.draw({ say: (th) => th, year: '' }).flat().filter((p) => p.slot).length;
  return JSON.stringify({
    id: design.id, for: name, size: `${design.w}x${design.h} ${design.unit}`,
    background: Array.isArray(design.page) ? design.page.slice(0, 2).join(' to ') : design.page,
    ...(slots ? { pictures: slots } : {}),
    texts: Object.fromEntries(textsOf(design, lang, now).map((s, i) => [i, s])),
  });
}

/** nameOf(design): what kind of design it is, in words. */
export function designPrompt({ brief, designs, nameOf, lang = 'th', now = new Date() }) {
  return [
    'Choose the ready-made design that suits the request best and write every text on it.',
    `The request: ${quoted(brief)}`,
    `Today is ${iso(now)}. Dates in Thai use the Buddhist era (Gregorian year + 543). A date without a year is the next one to come.`,
    '',
    'The designs, one a line. "texts" are the texts on it now, by number; "pictures" is how many places for a picture it has.',
    ...designs.map((d) => describe(d, nameOf(d), lang, now)),
    '',
    'Answer with JSON and nothing else: {"design": "<id>", "texts": {"0": "...", "1": "..."}, "colour": "#rrggbb"}',
    'Rules:',
    '- "design": an id from the list. What it is for matters most, then its mood.',
    `- "texts": every text of that design, by its number, in ${lang === 'th' ? 'Thai' : 'English'} unless the request is in or asks for another language.`,
    '- Each text stays in its place: the same role, the same number of lines (\\n) and about the same length. The largest texts are short headings.',
    '- Use every name, date, time, place and price in the request exactly. Never make one up: where the design needs one that is not given, keep "…" there. For a line that does not apply at all, give "".',
    `- ${DATES}`,
    '- "colour": only when the request names a colour or tone, the main colour to turn the design to; otherwise null.',
    '- No markdown and no emoji.',
  ].join('\n');
}

/** {design, texts, tone} from an answer, or null when it names none of `designs`. */
export function designReply(reply, designs) {
  const r = findJson(reply);
  const design = designs.find((d) => d.id === r?.design) || (designs.length === 1 && r?.texts ? designs[0] : null);
  if (!design) return null;
  const texts = {};
  for (const [i, v] of Object.entries(r.texts && typeof r.texts === 'object' ? r.texts : {})) {
    if (/^\d+$/.test(i) && typeof v === 'string') texts[i] = plain(v);
  }
  // Every text gone is a failed answer, not a wish.
  if (Object.values(texts).every((s) => !s)) return null;
  const colour = r.colour ?? r.color;
  return { design, texts, tone: /^#[0-9a-f]{6}$/i.test(colour || '') ? colour.toLowerCase() : '' };
}
