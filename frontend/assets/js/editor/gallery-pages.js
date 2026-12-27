// The ready-made designs offered for a new page. See gallery.js for the
// pieces; sizes are those of PRESETS in design.js. Only the bundled fonts are
// used, so a design looks the same everywhere and without a connection.
//
// {id, kind, unit, w, h, page: colour | [from, to, angle], draw({say, year})}
// say(th, en) picks the language; the name is the translation gallery.<id>.

import { box, circle, frame, rule, shape, together, words } from './gallery.js';

/** A stem with leaves, from x, y, `len` long towards `deg` (0 = right). */
function sprig(x, y, len, deg, color, pairs = 5) {
  const a = (deg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const out = [rule(x, y, x + ux * len, y + uy * len, color, len * 0.012)];
  for (let i = 1; i <= pairs; i++) {
    const d = (len * i) / (pairs + 0.4), size = len * 0.2 * (1 - (i - 1) / (pairs * 1.6));
    for (const side of [-1, 1]) {
      const b = a + side * 0.75;
      out.push(shape('ellipse', x + ux * d + Math.cos(b) * size * 0.5, y + uy * d + Math.sin(b) * size * 0.5, size, size * 0.38, color, { rot: deg + side * 43 }));
    }
  }
  return together(out);
}

/** A firework: rays around a point. */
function burst(cx, cy, r, color, rays = 12) {
  const out = [];
  for (let i = 0; i < rays; i++) {
    const a = (i * 2 * Math.PI) / rays, long = i % 2 ? 0.72 : 1;
    out.push(rule(cx + Math.cos(a) * r * 0.32, cy + Math.sin(a) * r * 0.32, cx + Math.cos(a) * r * long, cy + Math.sin(a) * r * long, color, r * 0.045, { endCap: 'dot' }));
  }
  return together(out);
}

function balloon(cx, cy, w, color, string) {
  const h = w * 1.2;
  return together(
    rule(cx, cy + h / 2 + w * 0.08, cx, cy + h / 2 + string, '#9b8f7a', w * 0.025),
    shape('triangle', cx, cy + h / 2 + w * 0.05, w * 0.16, w * 0.14, color),
    shape('ellipse', cx, cy, w, h, color),
    shape('ellipse', cx - w * 0.2, cy - h * 0.22, w * 0.16, h * 0.24, '#ffffff', { opacity: 0.45, rot: 25 }),
  );
}

/** Small dots here and there: [x, y, size, colour number]. */
const confetti = (spots, colors) => together(spots.map(([x, y, d, c]) => circle(x, y, d, colors[c % colors.length])));

/** A label with a coloured box around it. */
const button = (text, cx, cy, w, h, size, fill, color, more = {}) => together(
  shape('roundrect', cx, cy, w, h, fill, { radius: 100 }),
  words(text, cx, cy + size * 0.05, size, color, { font: 'Kanit', bold: true, max: w - h * 0.8, ...more }),
);

export const DESIGNS = [
  // ── cards ──
  {
    id: 'birthday', kind: 'card', unit: 'mm', w: 105, h: 148, page: '#fff4d6',
    draw: ({ say }) => [
      confetti([[12, 16, 3, 0], [22, 62, 2.4, 1], [90, 14, 2.6, 2], [96, 58, 3.2, 0], [9, 92, 2.6, 2], [96, 96, 2.4, 1], [12, 132, 3, 1], [93, 131, 3, 2], [52, 9, 2.4, 1], [30, 140, 2.2, 0], [76, 141, 2.4, 0]], ['#ff6b6b', '#4dabf7', '#ffc233']),
      balloon(33, 33, 21, '#4dabf7', 18), balloon(72, 31, 21, '#ffc233', 20), balloon(52.5, 26, 24, '#ff6b6b', 24),
      words(say('สุขสันต์\nวันเกิด', 'Happy\nBirthday'), 52.5, 90, 17.5, '#d6336c', { font: 'Mali', bold: true, lineHeight: 1.4, max: 82 }),
      words(say('ขอให้มีความสุขมาก ๆ ในทุกวัน', 'Wishing you a wonderful year'), 52.5, 121, 5.6, '#5c4b37', { font: 'Mali', max: 88 }),
      words(say('ด้วยรักจาก …', 'With love, …'), 52.5, 132, 4.6, '#8a7355', { font: 'Mali', max: 60 }),
    ],
  },
  {
    id: 'thanks', kind: 'card', unit: 'mm', w: 152, h: 102, page: '#f4f1e8',
    draw: ({ say }) => [
      sprig(7, 97, 50, -72, '#6b9080'), sprig(17, 98, 32, -30, '#a4c3b2', 4),
      sprig(145, 5, 50, 108, '#6b9080'), sprig(135, 4, 32, 150, '#a4c3b2', 4),
      words(say('ขอบคุณ', 'Thank You'), 76, 46, 27, '#2f5d50', { font: 'Charm', bold: true, max: 88 }),
      rule(62, 68, 90, 68, '#c9a227', 0.6),
      words(say('สำหรับน้ำใจและความช่วยเหลือ', 'for your kindness and support'), 76, 77, 5.8, '#44584f', { font: 'Sarabun', max: 92 }),
    ],
  },
  {
    id: 'newyear', kind: 'card', unit: 'mm', w: 152, h: 102, page: ['#0b1f4b', '#4a1d6e', 135],
    draw: ({ say, year }) => [
      burst(26, 26, 17, '#ffd76a', 16), burst(128, 24, 14, '#ff8fab', 14), burst(136, 74, 10, '#7bdff2'), burst(16, 76, 9, '#ff8fab'),
      confetti([[52, 10, 1.2, 0], [98, 12, 1, 1], [70, 7, 0.9, 1], [44, 92, 1.1, 0], [108, 94, 1.2, 1], [146, 48, 1, 0], [6, 52, 1, 1]], ['#ffd76a', '#ffffff']),
      words(say('สวัสดีปีใหม่', 'Happy New Year'), 76, 31, 13, '#ffffff', { font: 'Kanit', bold: true, max: 62 }),
      words(year, 76, 56, 34, '#ffd76a', { font: 'Kanit', bold: true, lineHeight: 1.1 }),
      words(say('ขอให้ปีนี้เป็นปีที่ดีของคุณและครอบครัว', 'Health, joy and good fortune to you and yours'), 76, 81, 5.4, '#e6e0ff', { font: 'Sarabun', max: 86 }),
    ],
  },
  {
    id: 'wedding', kind: 'card', unit: 'mm', w: 148, h: 210, page: '#fbf7f2',
    draw: ({ say }) => [
      together(frame(8, 8, 132, 194, '#b08d57', 0.7), frame(10.5, 10.5, 127, 189, '#b08d57', 0.25)),
      sprig(74, 40, 30, 180, '#93a78a', 5), sprig(74, 40, 30, 0, '#93a78a', 5),
      shape('heart', 74, 39, 9, 8.4, '#c98b8b'),
      words(say('ขอเรียนเชิญร่วมเป็นเกียรติ\nในงานมงคลสมรส', 'Together with their families\ninvite you to the wedding of'), 74, 59, 6, '#6d5c48', { max: 110 }),
      words(say('ชื่อเจ้าสาว', 'Bride'), 74, 87, 14, '#8a5a44', { font: 'Charm', bold: true, max: 110 }),
      words('&', 74, 101, 8, '#b08d57', { font: 'Charm' }),
      words(say('ชื่อเจ้าบ่าว', 'Groom'), 74, 122, 14, '#8a5a44', { font: 'Charm', bold: true, max: 110 }),
      rule(54, 138, 94, 138, '#b08d57', 0.4, { startCap: 'dot', endCap: 'dot' }),
      words(say('วันเสาร์ที่ … เดือน … พ.ศ. …', 'Saturday, … …'), 74, 149, 7, '#6d5c48', { bold: true, max: 110 }),
      words(say('เวลา 18.00 น.\nณ ชื่อสถานที่จัดงาน', 'at 6 p.m.\nName of the venue'), 74, 165, 5.8, '#6d5c48', { max: 110 }),
      words(say('ขออภัยหากมิได้มาเรียนเชิญด้วยตนเอง', 'Dinner and dancing to follow'), 74, 187, 4.4, '#9c8a72', { max: 110 }),
    ],
  },
  // ── business cards ──
  {
    id: 'namecard-band', kind: 'print', unit: 'mm', w: 90, h: 54, page: '#ffffff',
    draw: ({ say }) => [
      together(box(0, 0, 27, 54, '#1b3a8c'), box(27, 0, 1.6, 54, '#f5c400')),
      together(circle(13.5, 27, 17, '#ffffff'), words(say('โลโก้', 'Logo'), 13.5, 27, 5, '#1b3a8c', { font: 'Kanit', bold: true, max: 14 })),
      words(say('ชื่อ นามสกุล', 'Full Name'), 34, 13, 6.4, '#1b2440', { font: 'Kanit', bold: true, align: 'left', max: 50 }),
      words(say('ตำแหน่งงาน', 'Job title'), 34, 20, 3.4, '#5b6478', { font: 'Kanit', align: 'left', max: 50 }),
      rule(34, 25, 48, 25, '#f5c400', 0.6),
      words(say('โทร. 08x-xxx-xxxx\nname@example.com\nwww.example.com', 'Tel. 000 000 0000\nname@example.com\nwww.example.com'), 34, 34, 3, '#1b2440', { align: 'left', lineHeight: 1.55, max: 50 }),
      words(say('ที่อยู่บริษัท เลขที่ ถนน จังหวัด', 'Street, city, postcode'), 34, 46.5, 2.7, '#5b6478', { align: 'left', max: 50 }),
    ],
  },
  {
    id: 'namecard-dark', kind: 'print', unit: 'mm', w: 90, h: 54, page: '#1f2430',
    draw: ({ say }) => [
      together(rule(5, 5, 17, 5, '#d4af6a', 0.4), rule(5, 5, 5, 17, '#d4af6a', 0.4)),
      together(rule(85, 49, 73, 49, '#d4af6a', 0.4), rule(85, 49, 85, 37, '#d4af6a', 0.4)),
      words(say('ชื่อ นามสกุล', 'Full Name'), 45, 17, 7, '#f3e6c8', { font: 'Kanit', max: 66 }),
      words(say('ตำแหน่ง · ชื่อร้านหรือบริษัท', 'Job title · Company'), 45, 25, 3.2, '#b9bfcc', { font: 'Kanit', max: 66 }),
      rule(39, 30, 51, 30, '#d4af6a', 0.4),
      words(say('08x-xxx-xxxx  ·  name@example.com', '000 000 0000  ·  name@example.com'), 45, 36.5, 3.1, '#e7e9ee', { max: 66 }),
      words(say('Line: @yourshop', 'www.example.com'), 45, 42.5, 3.1, '#e7e9ee', { max: 50 }),
    ],
  },
  // ── flyers, notices, posters ──
  {
    id: 'flyer-sale', kind: 'print', unit: 'mm', w: 148, h: 210, page: '#d92b2b',
    draw: ({ say }) => [
      circle(8, 14, 62, '#e84a3c'), circle(146, 176, 84, '#c21f24'),
      words(say('ลดราคา', 'SALE'), 74, 34, 29, '#ffffff', { font: 'Kanit', bold: true, max: 130 }),
      together(
        shape('star', 74, 100, 98, 98, '#ffd400', { sides: 18, inner: 86 }),
        words(say('สูงสุด', 'up to'), 74, 76, 9, '#b3161b', { font: 'Kanit', bold: true }),
        words('50%', 74, 101, 34, '#b3161b', { font: 'Kanit', bold: true, lineHeight: 1.1, max: 76 }),
        words(say('ทุกชิ้นในร้าน', 'everything in store'), 74, 124, 7, '#5c1012', { font: 'Kanit', max: 62 }),
      ),
      words(say('วันนี้ – สิ้นเดือนนี้เท่านั้น', 'Until the end of the month'), 74, 161, 8.4, '#ffffff', { font: 'Kanit', bold: true, max: 126 }),
      together(
        box(0, 178, 148, 32, '#ffffff'),
        words(say('ชื่อร้านของคุณ', 'Your Shop'), 74, 188, 8, '#d92b2b', { font: 'Kanit', bold: true, max: 130 }),
        words(say('ที่อยู่ร้าน · โทร. 0x-xxx-xxxx · เปิดทุกวัน 9.00–20.00 น.', 'Address · Tel. 000 000 0000 · Open daily 9 a.m.–8 p.m.'), 74, 199, 4.3, '#4a4a4a', { max: 132 }),
      ),
    ],
  },
  {
    id: 'flyer-course', kind: 'print', unit: 'mm', w: 148, h: 210, page: '#ffffff',
    draw: ({ say }) => [
      box(0, 0, 148, 84, '#0f766e'), circle(134, 10, 58, '#14918a'), circle(12, 84, 26, '#fbbf24'),
      words(say('เปิดรับสมัครแล้ว', 'Now enrolling'), 14, 20, 7, '#fde68a', { font: 'Kanit', bold: true, align: 'left', max: 90 }),
      words(say('คอร์สเรียน\nภาษาอังกฤษ', 'English\ncourse'), 14, 47, 16, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.25, max: 118 }),
      ...[
        say('เรียนกลุ่มเล็ก ไม่เกิน 8 คน', 'Small groups of up to 8'),
        say('เริ่มได้ทุกระดับ มีทดสอบก่อนเรียน', 'All levels, with a placement test'),
        say('เรียนวันเสาร์–อาทิตย์ หรือออนไลน์', 'At weekends or online'),
      ].map((line, i) => together(
        circle(22, 109 + i * 17, 10, '#ccfbf1'),
        shape('check', 22, 109 + i * 17, 6, 6, '#0f766e', { thickness: 16 }),
        words(line, 32, 109 + i * 17, 6.6, '#1f2937', { font: 'Kanit', align: 'left', max: 104 }),
      )),
      button(say('สมัครภายในสิ้นเดือน ลด 10%', 'Sign up this month: 10% off'), 74, 168, 116, 15, 7, '#fbbf24', '#3b2f05'),
      words(say('ชื่อโรงเรียน · โทร. 0x-xxx-xxxx · Line: @yourschool', 'Your School · Tel. 000 000 0000 · www.example.com'), 74, 192, 4.8, '#4b5563', { max: 126 }),
    ],
  },
  {
    id: 'notice', kind: 'print', unit: 'mm', w: 210, h: 297, page: '#ffffff',
    draw: ({ say }) => [
      together(box(0, 0, 210, 12, '#1b3a8c'), box(0, 12, 210, 2.5, '#f5c400')),
      words(say('ประกาศ', 'NOTICE'), 105, 48, 30, '#1b3a8c', { font: 'Kanit', bold: true, max: 170 }),
      words(say('เรื่อง  หัวข้อของประกาศ', 'Subject of the notice'), 105, 76, 10, '#1f2937', { bold: true, max: 170 }),
      rule(75, 90, 135, 90, '#f5c400', 1),
      words(say(
        'พิมพ์รายละเอียดของประกาศที่นี่ บอกให้ชัดว่าเกิดอะไรขึ้น\nมีผลตั้งแต่วันไหน และผู้อ่านต้องทำอะไรบ้าง\n\n1.  รายละเอียดข้อที่หนึ่ง\n2.  รายละเอียดข้อที่สอง\n3.  รายละเอียดข้อที่สาม\n\nจึงประกาศให้ทราบโดยทั่วกัน',
        'Write what the notice is about here: what is happening,\nfrom which day, and what the reader has to do.\n\n1.  First point\n2.  Second point\n3.  Third point\n\nThank you for your cooperation.',
      ), 28, 152, 7.4, '#1f2937', { align: 'left', lineHeight: 1.65, max: 156 }),
      words(say('ประกาศ ณ วันที่ …', 'Date …'), 140, 226, 6.6, '#1f2937', { max: 80 }),
      together(
        rule(110, 252, 170, 252, '#1f2937', 0.4, { dash: 'dotted' }),
        words(say('(ชื่อ นามสกุล)\nตำแหน่ง', '(Full name)\nPosition'), 140, 262, 6.4, '#1f2937', { max: 80 }),
      ),
    ],
  },
  {
    id: 'closed', kind: 'print', unit: 'mm', w: 297, h: 210, page: '#fff8f0',
    draw: ({ say }) => [
      frame(9, 9, 279, 192, '#c0392b', 3, { kind: 'roundrect', radius: 10 }),
      words(say('ปิดทำการ', 'CLOSED'), 148.5, 62, 50, '#c0392b', { font: 'Kanit', bold: true, max: 240 }),
      words(say('วันที่ … ถึงวันที่ …', 'from … to …'), 148.5, 111, 20, '#2d2a26', { font: 'Kanit', bold: true, max: 240 }),
      rule(118, 132, 179, 132, '#c0392b', 1.2),
      words(say('เปิดให้บริการตามปกติวันที่ …', 'We are open again on …'), 148.5, 149, 14, '#2d2a26', { font: 'Kanit', max: 240 }),
      words(say('ขออภัยในความไม่สะดวก · ติดต่อ 0x-xxx-xxxx', 'Sorry for the inconvenience · Tel. 000 000 0000'), 148.5, 176, 9, '#7a6f63', { max: 240 }),
    ],
  },
  {
    id: 'certificate', kind: 'print', unit: 'mm', w: 297, h: 210, page: '#fffdf6',
    draw: ({ say }) => [
      together(frame(8, 8, 281, 194, '#1b3a8c', 2.4), frame(12.5, 12.5, 272, 185, '#c9a227', 0.8)),
      together(...[[20, 20, 0], [277, 20, 90], [277, 190, 180], [20, 190, 270]].map(([x, y, rot]) => shape('star', x, y, 8, 8, '#c9a227', { sides: 4, inner: 35, rot }))),
      words(say('ชื่อหน่วยงานหรือโรงเรียน', 'Name of the school or organisation'), 148.5, 27, 8, '#1b3a8c', { font: 'Kanit', bold: true, max: 220 }),
      words(say('เกียรติบัตร', 'Certificate'), 148.5, 61, 23, '#c9a227', { font: 'Charm', bold: true, max: 220 }),
      words(say('ให้ไว้เพื่อแสดงว่า', 'This is to certify that'), 148.5, 79, 7.6, '#374151', { max: 220 }),
      words(say('ชื่อ นามสกุล', 'Full Name'), 148.5, 102, 15, '#1b3a8c', { font: 'Charm', bold: true, max: 220 }),
      rule(78, 115, 219, 115, '#c9a227', 0.5),
      words(say('ได้ผ่านการอบรมหลักสูตร …\nให้ไว้ ณ วันที่ …', 'has completed the course …\non …'), 148.5, 131, 8, '#374151', { max: 220 }),
      ...[[74, say('(ชื่อผู้ลงนาม)\nตำแหน่ง', '(Name)\nPosition')], [223, say('(ชื่อผู้ลงนาม)\nตำแหน่ง', '(Name)\nPosition')]].map(([x, who]) => together(
        rule(x - 30, 170, x + 30, 170, '#374151', 0.4, { dash: 'dotted' }),
        words(who, x, 181, 6.4, '#374151', { max: 70 }),
      )),
      together(
        shape('star', 148.5, 170, 34, 34, '#c9a227', { sides: 24, inner: 88 }),
        circle(148.5, 170, 25, '#fffdf6', { fillOn: false, stroke: '#fffdf6', strokeWidth: 0.6 }),
        shape('star', 148.5, 170, 13, 13, '#fffdf6'),
      ),
    ],
  },
  {
    id: 'menu', kind: 'print', unit: 'mm', w: 210, h: 297, page: '#2b211b',
    draw: ({ say }) => {
      const part = (title, items, y) => [
        words(title, 105, y, 11, '#e8b04b', { font: 'Kanit', bold: true, max: 150 }),
        ...items.map(([name, price], i) => {
          const at = y + 17 + i * 14;
          return together(
            words(name, 26, at, 7.4, '#fbf3e4', { font: 'Kanit', align: 'left', max: 64 }),
            rule(94, at + 2, 164, at + 2, '#a08a72', 0.7, { dash: 'dotted' }),
            words(price, 184, at, 7.4, '#e8b04b', { font: 'Kanit', bold: true, align: 'right', max: 20 }),
          );
        }).flat(),
      ];
      return [
        frame(9, 9, 192, 279, '#e8b04b', 0.8),
        words(say('ชื่อร้านของคุณ', 'Your Café'), 105, 38, 18, '#fbf3e4', { font: 'Charm', bold: true, max: 160 }),
        words(say('เมนูแนะนำ', 'MENU'), 105, 58, 8, '#c9b8a4', { font: 'Kanit', max: 120 }),
        rule(80, 67, 130, 67, '#e8b04b', 0.5, { startCap: 'dot', endCap: 'dot' }),
        ...part(say('อาหาร', 'Food'), [
          [say('ข้าวผัดกุ้ง', 'Shrimp fried rice'), '80'], [say('ผัดไทย', 'Pad thai'), '70'],
          [say('ต้มยำกุ้ง', 'Tom yum soup'), '120'], [say('ส้มตำไทย', 'Papaya salad'), '60'],
        ], 84),
        ...part(say('เครื่องดื่ม', 'Drinks'), [
          [say('กาแฟเย็น', 'Iced coffee'), '55'], [say('ชาไทย', 'Thai tea'), '45'],
          [say('น้ำมะนาว', 'Lime juice'), '40'], [say('น้ำเปล่า', 'Water'), '15'],
        ], 172),
        words(say('เปิดทุกวัน 10.00–21.00 น. · โทร. 0x-xxx-xxxx', 'Open daily 10 a.m.–9 p.m. · Tel. 000 000 0000'), 105, 268, 6, '#c9b8a4', { max: 170 }),
      ];
    },
  },
  {
    id: 'poster-event', kind: 'print', unit: 'mm', w: 297, h: 420, page: ['#ff7a3d', '#c2185b', 160],
    draw: ({ say }) => [
      circle(228, 118, 230, '#ffb347', { opacity: 0.55 }), circle(228, 118, 165, '#ffd56b', { opacity: 0.7 }), circle(228, 118, 100, '#fff2c4'),
      together(...[[0, 60], [22, 105], [44, 78], [66, 130], [88, 92], [110, 50]].map(([x, h]) => box(24 + x, 220 - h, 14, h, '#ffffff', { kind: 'roundrect', radius: 100, opacity: 0.9 }))),
      words(say('เทศกาล\nดนตรี', 'Music\nFestival'), 24, 285, 46, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.12, max: 250 }),
      together(
        shape('roundrect', 90, 352, 132, 20, '#ffffff', { radius: 100 }),
        words(say('วันเสาร์ที่ … เวลา 17.00 น.', 'Saturday, … at 5 p.m.'), 90, 352, 9.6, '#c2185b', { font: 'Kanit', bold: true, max: 116 }),
      ),
      words(say('ณ ลานกิจกรรม ชื่อสถานที่จัดงาน', 'The Open Air Stage, name of the venue'), 24, 376, 10.5, '#ffffff', { font: 'Kanit', align: 'left', max: 250 }),
      words(say('เข้าชมฟรี · สอบถามโทร. 0x-xxx-xxxx', 'Free entry · Tel. 000 000 0000'), 24, 394, 8.4, '#ffe0d0', { font: 'Kanit', align: 'left', max: 250 }),
    ],
  },
  // ── for the screen ──
  {
    id: 'post-sale', kind: 'post', unit: 'px', w: 1080, h: 1080, page: ['#6d28d9', '#db2777', 135],
    draw: ({ say }) => [
      circle(960, 130, 420, '#ffffff', { opacity: 0.12 }), circle(90, 980, 340, '#ffffff', { opacity: 0.1 }),
      words(say('โปรโมชันพิเศษ', 'SPECIAL OFFER'), 540, 190, 74, '#fde68a', { font: 'Kanit', bold: true, max: 900 }),
      words(say('ซื้อ 1 แถม 1', 'Buy 1\nGet 1 Free'), 540, 440, 190, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1.1, max: say(940, 700) }),
      words(say('เฉพาะสินค้าที่ร่วมรายการ\nวันนี้ถึงสิ้นเดือน', 'On selected items\nuntil the end of the month'), 540, 690, 54, '#fce7f3', { font: 'Kanit', max: 900 }),
      button(say('สั่งซื้อทางแชตได้เลย', 'Message us to order'), 540, 890, 660, 124, 56, '#fde68a', '#5b1a7a'),
    ],
  },
  {
    id: 'post-quote', kind: 'post', unit: 'px', w: 1080, h: 1080, page: '#e9efe6',
    draw: ({ say }) => [
      frame(60, 60, 960, 960, '#7a9a82', 5),
      words('“', 540, 290, 330, '#7a9a82', { font: 'Charm', bold: true, lineHeight: 1 }),
      words(say('วันนี้อาจไม่ง่าย\nแต่ทุกก้าวเล็ก ๆ\nพาเราไปได้ไกล', 'Small steps\nevery day\ngo a long way'), 540, 540, 100, '#2f4637', { font: 'Mali', bold: true, lineHeight: 1.45, max: 840 }),
      rule(470, 800, 610, 800, '#7a9a82', 6),
      words(say('ชื่อเพจของคุณ', '@yourpage'), 540, 870, 46, '#5b7563', { font: 'Mali', max: 760 }),
    ],
  },
  {
    id: 'post-hiring', kind: 'post', unit: 'px', w: 1080, h: 1350, page: '#f5f7fb',
    draw: ({ say }) => [
      box(0, 0, 1080, 520, '#0b5fff'), circle(980, 80, 460, '#3b7dff'), circle(90, 520, 150, '#ffc233'),
      words(say('รับสมัครงาน', "We're\nhiring!"), 80, 260, 170, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.1, max: 900 }),
      words(say('ตำแหน่ง …  (2 อัตรา)', 'Job title …  (2 openings)'), 80, 670, 68, '#10214a', { font: 'Kanit', bold: true, align: 'left', max: 920 }),
      ...[
        say('วุฒิการศึกษา …', 'Education: …'), say('มีประสบการณ์ … ปีขึ้นไป', 'At least … years of experience'),
        say('เงินเดือนตามตกลง มีประกันสังคม', 'Good salary and benefits'),
      ].map((line, i) => together(
        circle(110, 800 + i * 100, 52, '#dbe7ff'),
        shape('check', 110, 800 + i * 100, 30, 30, '#0b5fff', { thickness: 18 }),
        words(line, 166, 800 + i * 100, 52, '#33415f', { font: 'Kanit', align: 'left', max: 830 }),
      )),
      together(
        box(0, 1150, 1080, 200, '#10214a'),
        words(say('ส่งประวัติมาที่ name@example.com\nหรือโทร. 0x-xxx-xxxx', 'Send your CV to name@example.com\nor call 000 000 0000'), 540, 1250, 50, '#ffffff', { font: 'Kanit', max: 960 }),
      ),
    ],
  },
  {
    id: 'story-open', kind: 'post', unit: 'px', w: 1080, h: 1920, page: ['#fff1e0', '#ffc9a9', 180],
    draw: ({ say }) => [
      circle(540, 760, 900, '#ffffff', { opacity: 0.65 }),
      sprig(90, 1580, 420, -80, '#6b9080', 6), sprig(990, 1580, 420, -100, '#6b9080', 6),
      words(say('ข่าวดี!', 'Good news!'), 540, 450, 92, '#d9480f', { font: 'Mali', bold: true, max: 800 }),
      words(say('เปิดร้าน\nใหม่แล้ว', 'Now\nOpen'), 540, 760, 200, '#5c2a12', { font: 'Kanit', bold: true, lineHeight: 1.15, max: 800 }),
      words(say('แวะมาทักทายกันได้ทุกวัน', 'Come and say hello'), 540, 1070, 62, '#7a4a30', { font: 'Mali', max: 780 }),
      button(say('9.00 – 20.00 น.', '9 a.m. – 8 p.m.'), 540, 1300, 560, 130, 64, '#d9480f', '#ffffff'),
      words(say('ชื่อร้าน · สถานที่ตั้ง', 'Your Shop · Address'), 540, 1470, 52, '#5c2a12', { font: 'Mali', max: 620 }),
    ],
  },
  {
    id: 'wide-talk', kind: 'post', unit: 'px', w: 1920, h: 1080, page: ['#0f172a', '#1e3a5f', 120],
    draw: ({ say }) => [
      circle(1650, 480, 760, '#22d3ee', { opacity: 0.14 }), circle(1650, 480, 520, '#22d3ee', { opacity: 0.22 }),
      together(circle(1650, 480, 300, '#22d3ee'), shape('triangle', 1666, 480, 120, 110, '#0f172a', { rot: 90 })),
      button(say('บรรยายออนไลน์ ฟรี', 'Free online talk'), 320, 210, 400, 84, 40, '#22d3ee', '#0f172a'),
      words(say('หัวข้อการบรรยาย\nพิมพ์ตรงนี้', 'Your talk title\ngoes here'), 120, 480, 120, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.25, max: 1080 }),
      words(say('โดย ชื่อวิทยากร ตำแหน่ง', 'with Speaker Name, position'), 120, 720, 54, '#a5f3fc', { font: 'Kanit', align: 'left', max: 1080 }),
      rule(120, 800, 360, 800, '#22d3ee', 6),
      words(say('วันพุธที่ …  เวลา 19.00 น.  ·  ลงทะเบียนที่ www.example.com', 'Wednesday, …  at 7 p.m.  ·  Sign up at www.example.com'), 120, 890, 48, '#ffffff', { font: 'Kanit', align: 'left', max: 1660 }),
    ],
  },
];
