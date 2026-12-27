import test from 'node:test';
import assert from 'node:assert/strict';
import { blankSample, designPrompt, designReply, fillWeekdays, onlyGiven, findJson, versionsOf, writePrompt, WRITE_MODES } from '../frontend/assets/js/editor/ai-words.js';
import { buildDesign, reflow, textsOf } from '../frontend/assets/js/editor/gallery.js';
import { DESIGNS, typeOf } from '../frontend/assets/js/editor/gallery-pages.js';
import { retone, toHex, toLch } from '../frontend/assets/js/editor/tone.js';

const now = new Date(2026, 11, 27);
const measure = (l) => ({ w: Math.max(...l.text.split('\n').map((s) => s.length)) * l.size * 0.5 + l.size * 0.2, padX: l.size * 0.1 });
const build = (d, more = {}) => { let n = 0; return buildDesign(d, { width: d.w * 2, measure, newId: () => `n${++n}`, now, ...more }); };
const byId = (id) => DESIGNS.find((d) => d.id === id);

test('JSON is found inside talk, code fences and strings with brackets', () => {
  assert.deepEqual(findJson('Sure! {not json} ```json\n{"a":"}{","b":[1]}\n``` done'), { a: '}{', b: [1] });
  assert.deepEqual(findJson('x ["a \\"q\\" ]", "b"] y', '['), ['a "q" ]', 'b']);
  assert.equal(findJson('{"cut": "off'), null);
  assert.equal(findJson(''), null);
});

test('the app, not the model, works out the day of the week', () => {
  assert.equal(fillWeekdays('{weekday:2027-02-14} ที่ 14 กุมภาพันธ์ 2570'), 'วันอาทิตย์ ที่ 14 กุมภาพันธ์ 2570');
  assert.equal(fillWeekdays('วัน{weekday:2027-02-15}ที่ 15'), 'วันจันทร์ที่ 15');
  assert.equal(fillWeekdays('{weekday:2027-02-14}, 14 February'), 'Sunday, 14 February');
  assert.equal(fillWeekdays('{weekday:2027-02-31}, soon'), '…, soon');
});

test('versions: plain words, each once, whatever comes back', () => {
  assert.deepEqual(versionsOf('```json\n["**สุขสันต์**\\nวันเกิด", "ก", "ก", "", 5, {"text":"ข"}]\n```'), ['สุขสันต์\nวันเกิด', 'ก', 'ข']);
  assert.deepEqual(versionsOf('I cannot do that.'), []);
  for (const mode of WRITE_MODES) assert.match(writePrompt({ mode, text: 'บ้าน "ริมน้ำ"\nสอง', now }), /"บ้าน \\"ริมน้ำ\\"\\nสอง"[\s\S]*about 2 lines/);
  assert.match(writePrompt({ ask: 'คำอวยพร', now }), /Today is 2026-12-27[\s\S]*Language: Thai/);
});

test('the prompt lists every design and stays a sane size', () => {
  for (const lang of ['th', 'en']) {
    const p = designPrompt({ brief: 'งานบวช', designs: DESIGNS, nameOf: typeOf, lang, now });
    for (const d of DESIGNS) assert.ok(p.includes(`"id":"${d.id}"`), d.id);
    assert.ok(new TextEncoder().encode(p).length < 100 * 1024, 'size');
  }
});

test('an answer is only taken for a design that was offered', () => {
  const offered = [byId('ordination-1'), byId('ordination-3')];
  const r = designReply('{"design":"ordination-3","texts":{"0":"งานบวช","x":"no","2":7},"colour":"#C9A227"}', offered);
  assert.deepEqual([r.design.id, r.texts, r.tone], ['ordination-3', { 0: 'งานบวช' }, '#c9a227']);
  assert.equal(designReply('{"design":"wedding-1","texts":{"0":"a"}}', offered), null);
  assert.equal(designReply('{"design":"ordination-3","texts":{"0":" "}}', offered), null);
  assert.equal(designReply('no', offered), null);
  assert.equal(designReply('{"design":"ordination-3","texts":{"0":"a"},"colour":"gold"}', offered).tone, '');
});

test('sample times, prices and numbers are not shown to the model', () => {
  assert.equal(blankSample('แห่นาค 13.00 น. · อุปสมบท 14.00 น.\nณ วัด … จังหวัด …'), 'แห่นาค … น. · อุปสมบท … น.\nณ วัด … จังหวัด …');
  assert.equal(blankSample('Open daily 9 a.m.–8 p.m. · Tel. 000 000 0000'), 'Open daily … · Tel. …');
  assert.equal(blankSample('1.  First point\n2.  Second'), '1.  First point\n2.  Second');
  for (const lang of ['th', 'en']) {
    for (const d of DESIGNS.filter((x) => typeOf(x) !== 'newyear')) {
      for (const s of textsOf(d, lang, now)) assert.doesNotMatch(blankSample(s).replace(/^\d+\.(?=\s)/gm, ''), /\d|@|www/, `${d.id}: ${s} → ${blankSample(s)}`);
    }
  }
});

test('times, prices and phone numbers nobody gave are left open', () => {
  // The first real answer: the sample's times came back for a request without any.
  const real = '{"design":"ordination-2","texts":{"1":"นาคสมชาย ใจดี","2":"วัน{weekday:2027-02-14}ที่ 14 กุมภาพันธ์ 2570","3":"แห่นาค 13.00 น. · อุปสมบท 14.00 น.\\nณ วัด … จังหวัด …"}}';
  const brief = 'การ์ดเชิญงานบวช นาคสมชาย ใจดี วันที่ 14 กุมภาพันธ์ 2570 โทนเขียว';
  assert.deepEqual(designReply(real, DESIGNS, brief).texts, { 1: 'นาคสมชาย ใจดี', 2: 'วันอาทิตย์ที่ 14 กุมภาพันธ์ 2570', 3: 'แห่นาค … น. · อุปสมบท … น.\nณ วัด … จังหวัด …' });
  assert.match(designReply(real, DESIGNS, `${brief} แห่นาค 13.00 น. บวช 14.00 น.`).texts[3], /แห่นาค 13.00 น. · อุปสมบท 14.00 น./);
  const same = (text, ask) => assert.equal(onlyGiven(text, ask), text, ask);
  same('อุปสมบท 14.00 น.', 'งานบวช บ่ายสอง');
  same('เวลา 14.00 น.', 'party at 2pm');
  same('6:30 p.m.', 'dinner 18.30');
  same('เวลา 10.00–18.00 น.', 'เปิด 10-18 น.');
  same('เวลา ๑๐.๐๐ น.', 'เริ่ม ๑๐.๐๐ น.');
  same('ลด 20% เหลือ ฿1,290 หรือ 99.50 บาท', 'ลด 20% เหลือ 1290 กับ 99.50 บาท');
  same('โทร. 081-234-5678', 'โทร 0812345678');
  same('Emma, 7th birthday, 14 February 2027', 'Emma turning seven');
  assert.equal(onlyGiven('ลด 50% เหลือ 199 บาท ฿290 199.-', 'ลดราคา'), 'ลด …% เหลือ … บาท ฿… ….-');
  assert.equal(onlyGiven('2 p.m. โทร. 02-123-4567', '14 February'), '… โทร. …');
});

test('a date the model left out next to its day of the week is put back', () => {
  const texts = (t, brief = '') => designReply(JSON.stringify({ design: 'event-3', texts: t }), DESIGNS, brief).texts;
  // A real answer: the day of the week was taken for the whole date.
  assert.deepEqual(texts({ 0: 'ดนตรีในสวน', 1: '', 2: 'วัน{weekday:2027-03-06} เวลา 17:00 น.\nณ สวนสาธารณะตัวอย่าง' }, 'โปสเตอร์งานดนตรีในสวน วันเสาร์ที่ 6 มีนาคม 2570 เริ่มห้าโมงเย็น ที่สวนสาธารณะตัวอย่าง โทนน้ำเงิน'),
    { 0: 'ดนตรีในสวน', 1: '', 2: 'วันเสาร์ที่ 6 มีนาคม 2570 เวลา 17:00 น.\nณ สวนสาธารณะตัวอย่าง' });
  assert.equal(texts({ 0: '{weekday:2027-03-06} at 6 p.m.' }, '6 p.m.')[0], 'Saturday, 6 March 2027 at 6 p.m.');
  assert.equal(texts({ 0: '{weekday:2027-03-06}\nRiverside' })[0], 'Saturday, 6 March 2027\nRiverside');
  assert.equal(texts({ 0: 'วัน{weekday:2027-03-06}ที่ … เวลา … น.' })[0], 'วันเสาร์ที่ 6 มีนาคม 2570 เวลา … น.');
  assert.deepEqual(texts({ 0: 'วัน{weekday:2027-03-06}', 1: '๖', 2: 'มีนาคม' }), { 0: 'วันเสาร์', 1: '๖', 2: 'มีนาคม' });
});

test('words go to their own places in every design; the rest stays', () => {
  for (const d of DESIGNS) {
    const own = textsOf(d, 'th', now);
    const texts = Object.fromEntries(own.map((_, i) => [i, `คำที่ ${i}`]));
    const drawn = build(d, { texts }).layers.filter((l) => l.type === 'text').map((l) => l.text);
    assert.deepEqual(drawn, Object.values(texts), d.id);
    assert.equal(build(d, { texts: { 0: '' } }).layers.length, build(d).layers.length - 1, d.id);
  }
  const d = byId('ordination-1');
  const [plain, more] = [build(d), build(d, { texts: { 0: 'ก\nข' } })].map((r) => r.layers.find((l) => l.type === 'text'));
  assert.equal(more.size, Math.floor(plain.size * 5) / 10);
});

test('a long line in a short place goes on more lines, broken between words', () => {
  const widthOf = (s) => s.length * 10;
  assert.deepEqual(reflow('สั้น', widthOf, 100), { text: 'สั้น', k: 1 });
  assert.deepEqual(reflow('ก ข\nค', widthOf, 10).text, 'ก ข\nค');
  const long = 'Wishing you health and happiness every single day of the year';
  const r = reflow(long, widthOf, 200);
  assert.equal(r.text.replace(/\n/g, ' '), long);
  assert.ok(r.text.includes('\n') && r.k > 200 / widthOf(long));
  assert.ok(Math.max(...r.text.split('\n').map(widthOf)) * r.k <= 200.001);
  const thai = 'แด่คุณแม่ที่รักขอให้สุขภาพแข็งแรงและมีความสุขในทุก ๆ วันตลอดไป';
  const lines = reflow(thai, widthOf, 200).text.split('\n');
  assert.ok(lines.length > 1 && lines.every((s) => !/^[ๆะ-ูๅ็-์]/.test(s)), lines.join('|'));
});

// ── tone ──

const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('colours survive the way there and back', () => {
  for (const c of ['#000000', '#ffffff', '#c78a12', '#1b2a4e', '#ff6b6b', '#808080']) assert.equal(toHex(toLch(c)), c);
});

test('every design turns to the colour asked for and stays as readable', () => {
  const hue = (h, of) => Math.abs(((h - of + 540) % 360) - 180);
  for (const d of DESIGNS) {
    const before = build(d);
    for (const tone of ['#c9a227', '#1d4ed8', '#15803d', '#db2777']) {
      const after = build(d, { tone });
      const paper = (r) => r.background.color || r.background.from;
      assert.deepEqual(after.layers.map((l) => l.text), before.layers.map((l) => l.text));
      before.layers.forEach((l, i) => {
        if (l.type !== 'text') return;
        const was = contrast(l.color, paper(before)), is = contrast(after.layers[i].color, paper(after));
        assert.ok(is > Math.min(was * 0.8, 4.5) , `${d.id} ${tone}: ${was.toFixed(1)} → ${is.toFixed(1)}`);
      });
      const colours = [paper(after), ...after.layers.flatMap((l) => [l.fill, l.color])].filter((c) => /^#/.test(c || '')).map(toLch).filter((c) => c.C > 0.04);
      if (colours.length) assert.ok(colours.some((c) => hue(c.h, toLch(tone).h) < 25), `${d.id} ${tone}`);
    }
  }
});

test('a design comes out in one tone, a soft one for a soft colour', () => {
  const off = (h, of) => Math.abs(((h - of + 540) % 360) - 180);
  for (const d of DESIGNS) {
    for (const tone of ['#654321', '#2e5a36', '#800080']) {
      const { background, layers } = build(d, { tone });
      const all = [background.color, background.from, background.to, ...layers.flatMap((l) => [l.fill, l.color, l.stroke])].filter((c) => /^#[0-9a-f]{6}$/i.test(c || '')).map(toLch);
      for (const c of all) if (c.C > 0.05) assert.ok(off(c.h, toLch(tone).h) < 42, `${d.id} ${tone} ${c.h.toFixed(0)}`);
    }
  }
  const page = toLch(build(byId('promo-3'), { tone: '#654321' }).background.from);
  assert.ok(off(page.h, toLch('#654321').h) < 12); // so dark that rounding to #rrggbb moves it a little
  assert.ok(toLch(build(byId('sale-1'), { tone: '#654321' }).background.color).C < 0.12);
});

test('a grey tone takes the colour out; no tone changes nothing', () => {
  const d = byId('sale-1');
  const grey = build(d, { tone: '#444444' });
  for (const l of grey.layers) if (l.fill) assert.ok(toLch(l.fill).C < 0.03, l.fill);
  const page = { w: 1, h: 1 }, same = { background: { type: 'solid', color: '#ffffff' }, layers: [] };
  assert.deepEqual(retone(same, '#ff0000', page), same);
  assert.deepEqual(retone(same, 'red', page), same);
});
