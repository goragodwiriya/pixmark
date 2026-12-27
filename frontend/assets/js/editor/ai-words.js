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

const DATES = 'If a day of the week is needed, never work it out yourself: write {weekday:YYYY-MM-DD} (Gregorian date) in its place, for example "{weekday:2027-02-14}", and the app puts the name of the day there. It stands for that name only: write the date itself after it as well.';

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** The texts of a design with the date added after a day of the week when it is on none of them. */
function withDates(texts) {
  const rest = arabic(Object.values(texts).join('\n').replace(/\{weekday:[^}]*\}/g, ' ')).replace(CLOCK, ' ');
  const added = new Set();
  return Object.fromEntries(Object.entries(texts).map(([i, text]) => [i, text.replace(/(วัน)?\{weekday:\s*(\d{4})-(\d{2})-(\d{2})\s*\}(\s*ที่(?=\s*…))?(\s*…)?/g, (all, day, y, m, d) => {
    const n = Number(d), month = Number(m) - 1;
    if (!THAI_MONTHS[month] || added.has(`${m}-${d}`) || new RegExp(`(?<![\\d.:])0?${n}(?![\\d:]|\\.\\d)`).test(rest)) return all;
    added.add(`${m}-${d}`);
    const token = `${day || ''}{weekday:${y}-${m}-${d}}`;
    return day || /[\u0E00-\u0E7F]/.test(text) ? `${token}ที่ ${n} ${THAI_MONTHS[month]} ${Number(y) + 543}`
      : `${token}, ${n} ${new Date(2000, month, 1).toLocaleString('en', { month: 'long' })} ${y}`;
  })]));
}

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

/**
 * A design's own text without its sample numbers, so none of them is taken
 * for a real one: times, prices, phone numbers, addresses on the net. The
 * numbers of a list stay.
 */
export function blankSample(text) {
  return text.replace(/\S*@[\w.]+|www\.[\w.]+/g, '…')
    .replace(/\d{1,2}\s*(?:[ap]\.m\.|noon)/g, '…')
    .replace(/^(\d+\.)(?=\s)|[฿$]? ?\d[\dx.,:-]*(?: ?[–-] ?\d[\dx.,:-]*)?(?: \d{3} \d{4})?/gm, (all, item) => item || (all.startsWith(' ') ? ' …' : '…'))
    .replace(/…(?:\s?[–-]\s?…)+/g, '…');
}

const arabic = (s) => String(s).replace(/[๐-๙]/g, (c) => c.charCodeAt(0) - 0x0e50).replace(/(\d),(?=\d{3})/g, '$1');
const CLOCK = /(\d{1,2})[.:](\d{2})(?!\d)(?:\s*([ap])\.?m\b\.?)?|(\d{1,2})\s*(?:([ap])\.?m\b\.?|noon\b)/gi;
/** Minutes past twelve o'clock, the same for 2 p.m. and 14.00. */
const minutes = (h, m = 0) => (Number(h) % 12) * 60 + Number(m);

/** Times, prices, percentages and phone numbers that `brief` does not give become "…". */
export function onlyGiven(text, brief) {
  const said = arabic(brief), digits = said.replace(/[\s-]/g, '');
  const numbers = new Set((said.match(/\d+(?:\.\d+)?/g) || []).map(Number));
  // A time in words ("บ่ายสอง", "half past six") cannot be compared: believed.
  const inWords = /โมง|ทุ่ม|เที่ยง|บ่าย|ตี\s*(?:\d|หนึ่ง|สอง|สาม|สี่|ห้า)|เวลา\s*\d{1,2}(?![\d.:])|\bat \d{1,2}(?![\d.:])|noon|midnight|o['’]?clock|\bpast\b/i.test(said);
  const times = new Set([...said.matchAll(CLOCK)].map((t) => minutes(t[1] ?? t[4], t[2])));
  for (const r of said.matchAll(/(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:น\.|น(?![ก-๙])|นาฬิกา|[ap]\.?m\b)/gi)) for (const h of [r[1], r[2]]) if (h) times.add(minutes(h));
  const known = (n) => numbers.has(Number(n));
  return text
    .replace(/\d[\d -]{7,}\d/g, (all) => (digits.includes(all.replace(/[\s-]/g, '')) ? all : '…'))
    .replace(CLOCK, (all, h, m, _, h2) => (inWords || times.has(minutes(h ?? h2, m)) || (m && said.includes(`${h}.${m}`)) ? all : '…'))
    .replace(/([฿$]\s?)(\d[\d,.]*\d|\d)|(\d[\d,.]*\d|\d)(?=\s?(?:%|บาท|baht\b|\.-))/gi, (all, sign, a, b) => (known((a ?? b).replace(/,/g, '')) ? all : `${sign || ''}…`));
}

/** What a model needs to know of a design to choose it and fill it in. */
function describe(design, name, lang, now) {
  const slots = design.draw({ say: (th) => th, year: '' }).flat().filter((p) => p.slot).length;
  return JSON.stringify({
    id: design.id, for: name, size: `${design.w}x${design.h} ${design.unit}`,
    background: Array.isArray(design.page) ? design.page.slice(0, 2).join(' to ') : design.page,
    ...(slots ? { pictures: slots } : {}),
    // The year of a new-year card is the right one already.
    texts: Object.fromEntries(textsOf(design, lang, now).map((s, i) => [i, design.id.startsWith('newyear') ? s : blankSample(s)])),
  });
}

/** nameOf(design): what kind of design it is, in words. */
export function designPrompt({ brief, designs, nameOf, lang = 'th', now = new Date() }) {
  return [
    'Choose the ready-made design that suits the request best and write every text on it.',
    `The request: ${quoted(brief)}`,
    `Today is ${iso(now)}. Dates in Thai use the Buddhist era (Gregorian year + 543). A date without a year is the next one to come.`,
    '',
    'The designs, one a line. "texts" are sample texts that show what goes where, by number; "pictures" is how many places for a picture it has.',
    ...designs.map((d) => describe(d, nameOf(d), lang, now)),
    '',
    'Answer with JSON and nothing else: {"design": "<id>", "texts": {"0": "...", "1": "..."}, "colour": "#rrggbb"}',
    'Rules:',
    '- "design": an id from the list. What it is for matters most, then its mood.',
    `- "texts": every text of that design, by its number, in ${lang === 'th' ? 'Thai' : 'English'} unless the request is in or asks for another language.`,
    '- Each text stays in its place: the same role, the same number of lines (\\n) and about the same length. The largest texts are short headings.',
    '- Use every name, date, time, place and price in the request exactly. Never make one up: where the design needs one that is not given, keep "…" there. For a line that does not apply at all, give "".',
    '- Claims in the samples (free entry, open daily, take-away, join today) are not true of this request: leave them out unless the request says so.',
    `- ${DATES}`,
    '- "colour": only when the request names a colour or tone, the main colour to turn the design to; otherwise null.',
    '- No markdown and no emoji.',
  ].join('\n');
}

/** {design, texts, tone} from an answer to `brief`, or null when it names none of `designs`. */
export function designReply(reply, designs, brief) {
  const r = findJson(reply);
  const design = designs.find((d) => d.id === r?.design) || (designs.length === 1 && r?.texts ? designs[0] : null);
  if (!design) return null;
  const words = Object.entries(r.texts && typeof r.texts === 'object' ? r.texts : {}).filter(([i, v]) => /^\d+$/.test(i) && typeof v === 'string');
  const texts = withDates(Object.fromEntries(words));
  for (const i of Object.keys(texts)) texts[i] = onlyGiven(plain(texts[i]), brief);
  // Every text gone is a failed answer, not a wish.
  if (Object.values(texts).every((s) => !s)) return null;
  const colour = r.colour ?? r.color;
  return { design, texts, tone: /^#[0-9a-f]{6}$/i.test(colour || '') ? colour.toLowerCase() : '' };
}
