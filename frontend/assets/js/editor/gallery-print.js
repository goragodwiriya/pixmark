// Ready-made business cards, flyers, notices, menus and posters. See gallery-pages.js.

import { box, circle, frame, rule, shape, slot, together, words } from './gallery.js';
import { art, button, corners } from './gallery-parts.js';

export const PRINTS = [
  // ── namecard ──
  {
    id: 'namecard-1', unit: 'mm', w: 90, h: 54, page: '#ffffff',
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
    id: 'namecard-2', unit: 'mm', w: 90, h: 54, page: '#1f2430',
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
  {
    id: 'namecard-3', unit: 'mm', w: 90, h: 54, page: '#ffffff',
    draw: ({ say }) => [
      together(box(60, 0, 30, 54, '#e8f0ee'), circle(75, 27, 27, '#ffffff')),
      slot(75, 27, 24, 24, { slot: 'person', mask: 'ellipse' }),
      rule(7, 9, 7, 24, '#12806a', 1.1),
      words(say('ชื่อ นามสกุล', 'Full Name'), 11, 13, 6, '#16302a', { font: 'Kanit', bold: true, align: 'left', max: 45 }),
      words(say('ตำแหน่งงาน', 'Job title'), 11, 21, 3.4, '#12806a', { font: 'Kanit', align: 'left', max: 45 }),
      words(say('08x-xxx-xxxx\nname@example.com\nwww.example.com', '000 000 0000\nname@example.com\nwww.example.com'), 7, 37.5, 3, '#3f5650', { font: 'Kanit', align: 'left', lineHeight: 1.6, max: 49 }),
    ],
  },
  {
    id: 'namecard-4', unit: 'mm', w: 90, h: 54, page: ['#6a5cff', '#d14fd6', 120],
    draw: ({ say }) => [
      circle(84, 6, 42, '#ffffff', { opacity: 0.12 }), circle(78, 50, 26, '#ffffff', { opacity: 0.12 }), art('art-dots', 79, 27, 11, '#ffffff', { opacity: 0.55 }),
      words(say('ชื่อ นามสกุล', 'Full Name'), 8, 16, 7, '#ffffff', { font: 'Kanit', bold: true, align: 'left', max: 60 }),
      words(say('ครีเอเตอร์ · นักออกแบบ', 'Creator · Designer'), 8, 24.5, 3.5, '#f0e4ff', { font: 'Kanit', align: 'left', max: 60 }),
      box(8, 32, 56, 14, '#ffffff', { kind: 'roundrect', radius: 30 }),
      words(say('08x-xxx-xxxx\n@yourname', '000 000 0000\n@yourname'), 12, 39, 3.2, '#4b3fbf', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.5, max: 48 }),
    ],
  },
  // ── sale ──
  {
    id: 'sale-1', unit: 'mm', w: 148, h: 210, page: '#d92b2b',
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
    id: 'sale-2', unit: 'mm', w: 148, h: 210, page: '#fff6e6',
    draw: ({ say }) => [
      art('art-blob', 78, 92, 150, '#ffd891'), slot(74, 97, 104, 78, { radius: 10, border: 2.4, borderColor: '#ffffff' }),
      words(say('สินค้าใหม่ ราคาพิเศษ', 'New in, special price'), 74, 17, 6.4, '#c2410c', { font: 'Kanit', bold: true, max: 124 }),
      words(say('ชื่อสินค้า', 'Product'), 74, 36, 19, '#4a1d0a', { font: 'Kanit', bold: true, max: 126 }),
      together(
        shape('star', 119, 133, 44, 44, '#e11d48', { sides: 12, inner: 84 }),
        words(say('เพียง', 'only'), 119, 122, 5, '#ffffff', { font: 'Kanit', max: 26 }),
        words('199.-', 119, 134, 11.5, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1.1, max: 33 }),
      ),
      words(say('•  จุดเด่นข้อที่หนึ่ง\n•  จุดเด่นข้อที่สอง\n•  จุดเด่นข้อที่สาม', '•  First good reason\n•  Second good reason\n•  Third good reason'), 22, 163, 6, '#4a1d0a', { font: 'Kanit', align: 'left', lineHeight: 1.5, max: 74 }),
      together(
        box(0, 186, 148, 24, '#c2410c'),
        words(say('ชื่อร้าน · โทร. 0x-xxx-xxxx · Line: @yourshop', 'Your Shop · Tel. 000 000 0000'), 74, 198, 5.4, '#ffffff', { font: 'Kanit', bold: true, max: 130 }),
      ),
    ],
  },
  {
    id: 'sale-3', unit: 'mm', w: 148, h: 210, page: '#ffd60a',
    draw: ({ say }) => [
      art('art-rays', 74, 84, 330, '#ffe24d'),
      shape('rect', 74, 84, 128, 62, '#111111', { rot: -5 }),
      words('SALE', 74, 86, 46, '#ffd60a', { font: 'Kanit', bold: true, lineHeight: 1.1, rot: -5, max: 114 }),
      words(say('ลดล้างสต็อก', 'Clearance'), 74, 32, 15, '#111111', { font: 'Kanit', bold: true, max: 126 }),
      words(say('ลดทุกชิ้น 30–70%', '30–70% off everything'), 74, 137, 12, '#111111', { font: 'Kanit', bold: true, max: 126 }),
      button(say('วันที่ … – … เท่านั้น', 'Only … – …'), 74, 159, 92, 14, 6.6, '#111111', '#ffffff'),
      words(say('ชื่อร้านของคุณ\nที่อยู่ร้าน · โทร. 0x-xxx-xxxx', 'Your Shop\nAddress · Tel. 000 000 0000'), 74, 189, 5.4, '#111111', { font: 'Kanit', max: 126 }),
    ],
  },
  // ── course ──
  {
    id: 'course-1', unit: 'mm', w: 148, h: 210, page: '#ffffff',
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
    id: 'course-2', unit: 'mm', w: 148, h: 210, page: '#f3f0ff',
    draw: ({ say }) => [
      art('art-blob', 103, 73, 118, '#8b5cf6'), art('art-dots', 26, 122, 24, '#c4b5fd'),
      slot(101, 76, 70, 92, { slot: 'person', mask: 'arch', border: 2.2, borderColor: '#ffffff' }),
      words(say('คอร์สออนไลน์', 'Online course'), 12, 22, 5.6, '#7c3aed', { font: 'Kanit', bold: true, align: 'left', max: 60 }),
      words(say('ชื่อ\nคอร์ส\nเรียน', 'Course\nname\nhere'), 12, 66, 15.5, '#2e1065', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.3, max: 50 }),
      together(
        box(12, 136, 124, 34, '#ffffff', { kind: 'roundrect', radius: 14 }),
        ...[[33, '12', say('บทเรียน', 'lessons')], [74, '6', say('ชั่วโมง', 'hours')], [115, '1', say('ใบรับรอง', 'certificate')]].flatMap(([x, n, label]) => [
          words(n, x, 148, 12, '#7c3aed', { font: 'Kanit', bold: true, lineHeight: 1.1 }), words(label, x, 161, 4.8, '#4c3a78', { font: 'Kanit', max: 36 })]),
      ),
      button(say('สมัครวันนี้ ลดทันที 20%', 'Join today, save 20%'), 74, 182, 124, 14, 6.4, '#2e1065', '#ffffff'),
      words(say('สอนโดย ชื่อผู้สอน · www.example.com', 'with Teacher Name · www.example.com'), 74, 199, 4.4, '#4c3a78', { font: 'Kanit', max: 124 }),
    ],
  },
  {
    id: 'course-3', unit: 'mm', w: 148, h: 210, page: '#d8f3ff',
    draw: ({ say }) => [
      together(circle(22, 24, 22, '#ffffff'), circle(36, 20, 26, '#ffffff'), circle(50, 25, 20, '#ffffff')),
      art('art-rays', 126, 22, 44, '#ffd23f'), circle(126, 22, 22, '#ffb703'),
      box(0, 176, 148, 34, '#7cc576'), circle(20, 180, 48, '#7cc576'), circle(120, 182, 60, '#7cc576'),
      words(say('ค่ายศิลปะเด็ก', 'Kids Art Camp'), 74, 62, 19, '#e85d04', { font: 'Mali', bold: true, max: 128 }),
      words(say('สนุกคิด สนุกทำ ปิดเทอมนี้', 'Make, play and learn this holiday'), 74, 82, 6.4, '#23506b', { font: 'Mali', bold: true, max: 126 }),
      ...[['#ff8fab', say('อายุ\n6–12 ปี', 'Ages\n6–12')], ['#ffd23f', say('วันละ\n3 ชั่วโมง', '3 hours\na day')], ['#90dbb4', say('รวม\nอุปกรณ์', 'All tools\nincluded')]].map(([c, label], i) => together(
        circle(32 + i * 42, 115, 36, c), words(label, 32 + i * 42, 115, 5.6, '#23384a', { font: 'Mali', bold: true, max: 30 }),
      )),
      words(say('วันที่ … – … เดือน …\nณ ชื่อสถานที่', '… – … …\nName of the place'), 74, 149, 6.4, '#23506b', { font: 'Mali', bold: true, max: 126 }),
      words(say('สอบถามโทร. 0x-xxx-xxxx', 'Call 000 000 0000'), 74, 192, 7, '#ffffff', { font: 'Mali', bold: true, max: 126 }),
    ],
  },
  // ── notice ──
  {
    id: 'notice-1', unit: 'mm', w: 210, h: 297, page: '#ffffff',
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
    id: 'notice-2', unit: 'mm', w: 210, h: 297, page: '#f7f8fa',
    draw: ({ say }) => [
      together(box(0, 0, 210, 96, '#e4572e'), circle(190, 12, 90, '#ee7a58'), circle(168, 96, 40, '#f7b733')),
      words(say('แจ้งให้ทราบ', 'Please note'), 20, 27, 9, '#ffe3d8', { font: 'Kanit', bold: true, align: 'left', max: 130 }),
      words(say('หัวข้อ\nประกาศ', 'Notice\ntitle'), 20, 62, 22, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.25, max: 140 }),
      ...[
        [say('เรื่องอะไร', 'What'), say('อธิบายสั้น ๆ ว่าเกิดอะไรขึ้น\nและเกี่ยวข้องกับใคร', 'Say in a few words what is happening\nand who it is for')],
        [say('เมื่อไร', 'When'), say('ตั้งแต่วันที่ … ถึงวันที่ …\nเวลา … น.', 'From … to …\nat …')],
        [say('ต้องทำอะไร', 'What to do'), say('บอกสิ่งที่ผู้อ่านต้องทำ\nหรือช่องทางติดต่อ', 'What the reader has to do,\nor who to contact')],
      ].map(([title, body], i) => together(
        box(20, 114 + i * 50, 170, 42, '#ffffff', { kind: 'roundrect', radius: 12 }), box(20, 120 + i * 50, 3, 30, '#e4572e'),
        words(title, 32, 124 + i * 50, 8, '#e4572e', { font: 'Kanit', bold: true, align: 'left', max: 148 }),
        words(body, 32, 141 + i * 50, 6.6, '#2b2f38', { font: 'Kanit', align: 'left', lineHeight: 1.45, max: 148 }),
      )),
      words(say('ชื่อหน่วยงาน · โทร. 0x-xxx-xxxx', 'Organisation · Tel. 000 000 0000'), 105, 277, 6.4, '#6b7280', { font: 'Kanit', max: 170 }),
    ],
  },
  {
    id: 'notice-3', unit: 'mm', w: 210, h: 297, page: '#ffffff',
    draw: ({ say }) => [
      slot(105, 66, 178, 100, { radius: 6 }),
      shape('roundrect', 47, 116, 62, 15, '#0f766e', { radius: 100 }), words(say('ข่าวประชาสัมพันธ์', 'News'), 47, 116.4, 6, '#ffffff', { font: 'Kanit', bold: true, max: 52 }),
      words(say('หัวข้อข่าวหรือกิจกรรม', 'Headline of the news'), 16, 144, 15, '#12312e', { font: 'Kanit', bold: true, align: 'left', max: 178 }),
      words(say(
        'พิมพ์รายละเอียดของข่าวหรือกิจกรรมที่นี่ ใครทำอะไร ที่ไหน เมื่อไร\nและทำไมผู้อ่านจึงควรสนใจ เขียนสั้น ๆ ให้จบในย่อหน้าเดียว\nถ้ามีรายละเอียดมาก ให้บอกที่อ่านต่อ',
        'Write the news here: who does what, where and when,\nand why it matters to the reader. Keep it to one paragraph,\nand say where to read more.',
      ), 16, 178, 6.6, '#374151', { align: 'left', lineHeight: 1.65, max: 178 }),
      ...[[say('วันที่', 'Date'), '… … …'], [say('เวลา', 'Time'), say('… น.', '…')], [say('สถานที่', 'Place'), '…']].map(([a, b], i) => together(
        box(16 + i * 61, 210, 56, 34, '#e6f4f1', { kind: 'roundrect', radius: 12 }),
        words(a, 44 + i * 61, 219, 5.6, '#0f766e', { font: 'Kanit', bold: true, max: 48 }), words(b, 44 + i * 61, 232, 8, '#12312e', { font: 'Kanit', bold: true, max: 48 }),
      )),
      rule(16, 260, 194, 260, '#0f766e', 0.6),
      words(say('ชื่อหน่วยงาน · www.example.com · โทร. 0x-xxx-xxxx', 'Organisation · www.example.com · Tel. 000 000 0000'), 105, 273, 5.6, '#4b5563', { font: 'Kanit', max: 178 }),
    ],
  },
  // ── closed ──
  {
    id: 'closed-1', unit: 'mm', w: 297, h: 210, page: '#fff8f0',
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
    id: 'closed-2', unit: 'mm', w: 297, h: 210, page: '#15181e',
    draw: ({ say }) => [
      box(0, 0, 12, 210, '#ffb703'), circle(262, 40, 150, '#1f242d'),
      words(say('ร้านปิดวันนี้', 'Closed today'), 32, 62, 38, '#ffffff', { font: 'Kanit', bold: true, align: 'left', max: 235 }),
      words(say('พบกันใหม่วันที่ …', 'See you again on …'), 32, 106, 20, '#ffb703', { font: 'Kanit', bold: true, align: 'left', max: 235 }),
      rule(32, 130, 82, 130, '#ffb703', 1.4),
      words(say('สั่งของหรือสอบถามได้ที่ Line: @yourshop\nหรือโทร. 0x-xxx-xxxx', 'Order or ask us at www.example.com\nor call 000 000 0000'), 32, 160, 11, '#c5cad3', { font: 'Kanit', align: 'left', max: 235 }),
    ],
  },
  {
    id: 'closed-3', unit: 'mm', w: 297, h: 210, page: '#e4f1ea',
    draw: ({ say }) => [
      art('art-branch', 32, 140, 54, '#8fbfa4', { rot: 14 }), art('art-branch', 265, 140, 54, '#8fbfa4', { rot: -14 }),
      art('art-flower', 30, 32, 32, '#f4a698'), art('art-flower', 267, 32, 32, '#f4a698'), art('art-flower', 62, 20, 15, '#ffd58a'), art('art-flower', 235, 20, 15, '#ffd58a'),
      words(say('ขอหยุดพักนะคะ', "We're on holiday"), 148.5, 66, 30, '#2f6b4f', { font: 'Mali', bold: true, max: 190 }),
      together(
        box(68, 96, 161, 38, '#ffffff', { kind: 'roundrect', radius: 40 }),
        words(say('หยุดวันที่ … – …', 'Closed … – …'), 148.5, 115.5, 17, '#2f6b4f', { font: 'Mali', bold: true, max: 142 }),
      ),
      words(say('กลับมาเปิดวันที่ …\nแล้วเจอกันใหม่นะ', 'Back on …\nSee you soon!'), 148.5, 162, 13, '#3f5c4e', { font: 'Mali', max: 150 }),
    ],
  },
  // ── certificate ──
  {
    id: 'certificate-1', unit: 'mm', w: 297, h: 210, page: '#fffdf6',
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
    id: 'certificate-2', unit: 'mm', w: 297, h: 210, page: '#ffffff',
    draw: ({ say }) => [
      together(circle(0, 0, 150, '#0f3d5c'), circle(0, 0, 118, '#1c7c9c'), circle(0, 0, 84, '#f2b134')),
      together(circle(297, 210, 150, '#0f3d5c'), circle(297, 210, 118, '#1c7c9c'), circle(297, 210, 84, '#f2b134')),
      words(say('ใบประกาศนียบัตร', 'CERTIFICATE'), 160, 40, 21, '#0f3d5c', { font: 'Kanit', bold: true, max: 168 }),
      words(say('มอบให้เพื่อแสดงว่า', 'This is proudly presented to'), 160, 65, 7.6, '#5b6b78', { font: 'Kanit', max: 160 }),
      words(say('ชื่อ นามสกุล', 'Full Name'), 148.5, 89, 19, '#1c7c9c', { font: 'Kanit', bold: true, max: 190 }),
      rule(78, 104, 219, 104, '#f2b134', 1),
      words(say('ผ่านการอบรมหลักสูตร …\nระหว่างวันที่ … ถึงวันที่ …', 'for completing the course …\nfrom … to …'), 148.5, 121, 7.8, '#33424e', { font: 'Kanit', max: 200 }),
      ...[92, 176].map((x) => together(
        rule(x - 32, 166, x + 32, 166, '#33424e', 0.4), words(say('ชื่อผู้ลงนาม\nตำแหน่ง', 'Name\nPosition'), x, 177, 6.2, '#33424e', { font: 'Kanit', max: 62 }),
      )),
    ],
  },
  {
    id: 'certificate-3', unit: 'mm', w: 297, h: 210, page: '#fbf6ea',
    draw: ({ say }) => [
      frame(9, 9, 279, 192, '#8c6b2f', 0.8), ...corners('art-corner', 297, 210, 13, 46, '#8c6b2f'),
      art('art-laurel', 148.5, 42, 48, '#b38b3c'), shape('star', 148.5, 39, 15, 15, '#b38b3c'),
      words(say('เกียรติบัตร', 'Certificate of Merit'), 148.5, 84, 21, '#6b4e1c', { font: 'Charm', bold: true, max: 200 }),
      words(say('ขอมอบให้แก่', 'awarded to'), 148.5, 100, 7, '#6d6047', { max: 200 }),
      words(say('ชื่อ นามสกุล', 'Full Name'), 148.5, 119, 13, '#2f2614', { font: 'Charm', bold: true, max: 200 }),
      art('art-divider', 148.5, 136, 70, '#b38b3c'),
      words(say('รางวัล …  กิจกรรม …\nให้ไว้ ณ วันที่ …', 'for …\non …'), 148.5, 151, 7, '#4c422e', { max: 200 }),
      together(rule(112, 175, 185, 175, '#4c422e', 0.4, { dash: 'dotted' }), words(say('(ชื่อผู้ลงนาม)\nตำแหน่ง', '(Name)\nPosition'), 148.5, 185, 5.8, '#4c422e', { max: 80 })),
    ],
  },
  // ── menu ──
  {
    id: 'menu-1', unit: 'mm', w: 210, h: 297, page: '#2b211b',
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
    id: 'menu-2', unit: 'mm', w: 210, h: 297, page: '#fffaf2',
    draw: ({ say }) => [
      together(box(0, 0, 210, 62, '#c8441b'), circle(24, 0, 56, '#d95f33'), circle(196, 62, 60, '#d95f33')),
      words(say('ร้านอร่อยดี', 'Good Food'), 105, 27, 20, '#ffffff', { font: 'Mali', bold: true, max: 170 }),
      words(say('จานเด็ดประจำร้าน', 'House specials'), 105, 48, 8, '#ffe1c9', { font: 'Mali', max: 150 }),
      ...[
        [say('ชื่อเมนูที่หนึ่ง', 'First dish'), '89'], [say('ชื่อเมนูที่สอง', 'Second dish'), '99'], [say('ชื่อเมนูที่สาม', 'Third dish'), '120'],
      ].map(([name, price], i) => {
        const y = 100 + i * 64, left = i % 2 === 0, px = left ? 52 : 158, tx = left ? 90 : 20;
        return together(
          slot(px, y, 54, 54, { mask: 'ellipse', border: 2, borderColor: '#f2b880' }),
          words(name, tx, y - 14, 10, '#3b1f12', { font: 'Mali', bold: true, align: 'left', max: 100 }),
          words(say('บอกรสชาติหรือวัตถุดิบสั้น ๆ', 'What is in it, in a few words'), tx, y + 1, 5.8, '#8a6a55', { font: 'Mali', align: 'left', max: 100 }),
          words(say(`${price} บาท`, `$ ${price}`), tx, y + 15, 9.4, '#c8441b', { font: 'Mali', bold: true, align: 'left', max: 90 }),
        );
      }),
      words(say('รับสั่งกลับบ้าน · โทร. 0x-xxx-xxxx', 'Take-away · Tel. 000 000 0000'), 105, 278, 7, '#3b1f12', { font: 'Mali', bold: true, max: 170 }),
    ],
  },
  {
    id: 'menu-3', unit: 'mm', w: 148, h: 210, page: '#22402f',
    draw: ({ say }) => {
      const list = (title, items, y) => [
        words(title, 16, y, 7.4, '#f3c77b', { font: 'Kanit', bold: true, align: 'left', max: 90 }),
        ...items.map(([name, price], i) => together(
          words(name, 16, y + 11 + i * 9, 5, '#f3efe2', { font: 'Kanit', align: 'left', max: 88 }),
          words(price, 132, y + 11 + i * 9, 5, '#f3efe2', { font: 'Kanit', bold: true, align: 'right', max: 20 }),
        )),
      ];
      return [
        art('art-branch', 128, 26, 26, '#3f6b50', { rot: 38 }), art('art-branch', 16, 30, 22, '#3f6b50', { rot: -30 }),
        words(say('คาเฟ่ของเรา', 'Our Café'), 74, 27, 14, '#ffffff', { font: 'Sriracha', max: 100 }),
        words(say('กาแฟ · ชา · ขนม', 'Coffee · Tea · Cakes'), 74, 42, 4.6, '#a9c4b2', { font: 'Kanit', max: 100 }),
        rule(16, 52, 132, 52, '#f3c77b', 0.4),
        ...list(say('กาแฟ', 'Coffee'), [[say('เอสเปรสโซ', 'Espresso'), '50'], [say('อเมริกาโน', 'Americano'), '55'], [say('ลาเต้', 'Latte'), '65']], 64),
        ...list(say('ชาและอื่น ๆ', 'Tea and more'), [[say('ชาไทย', 'Thai tea'), '50'], [say('มัทฉะลาเต้', 'Matcha latte'), '75'], [say('โกโก้', 'Cocoa'), '60']], 109),
        ...list(say('ขนม', 'Cakes'), [[say('ครัวซองต์', 'Croissant'), '65'], [say('บราวนี่', 'Brownie'), '55']], 154),
        words(say('เปิดทุกวัน 8.00–18.00 น.', 'Open daily 8 a.m.–6 p.m.'), 74, 195, 4.6, '#a9c4b2', { font: 'Kanit', max: 116 }),
      ];
    },
  },
  // ── event ──
  {
    id: 'event-1', unit: 'mm', w: 297, h: 420, page: ['#ff7a3d', '#c2185b', 160],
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
  {
    id: 'event-2', unit: 'mm', w: 297, h: 420, page: '#f3ece2',
    draw: ({ say }) => [
      circle(238, 72, 150, '#e76f51'), shape('arch', 148.5, 160, 216, 250, '#264653', {}), slot(148.5, 166, 196, 230, { mask: 'arch' }),
      words(say('นิทรรศการ\nศิลปะร่วมสมัย', 'Contemporary\nArt Exhibition'), 24, 327, 25, '#264653', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.25, max: 250 }),
      rule(24, 366, 68, 366, '#e76f51', 2),
      words(say('วันที่ … – … เดือน …\nเวลา 10.00–18.00 น.', '… – … …\n10 a.m.–6 p.m.'), 24, 387, 8.6, '#264653', { font: 'Kanit', align: 'left', max: 120 }),
      words(say('หอศิลป์ …\nเข้าชมฟรี', 'Gallery …\nFree entry'), 273, 387, 8.6, '#264653', { font: 'Kanit', bold: true, align: 'right', max: 120 }),
    ],
  },
  {
    id: 'event-3', unit: 'mm', w: 297, h: 420, page: '#10154a',
    draw: ({ say }) => [
      together(circle(74, 74, 148, '#ff5d73'), box(148.5, 0, 148.5, 148, '#ffc93c'), shape('triangle', 222.7, 74, 148, 148, '#10154a'), box(0, 148, 148.5, 74, '#2ec4b6'), circle(222.7, 222, 148, '#f4f1ff')),
      box(148.5, 222, 148.5, 76, '#10154a'), art('art-dots', 74, 185, 50, '#10154a'),
      words(say('งานสัมมนา\nประจำปี', 'Annual\nConference'), 24, 276, 34, '#ffffff', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.2, max: 250 }),
      words(say('แลกเปลี่ยนความรู้ พบผู้เชี่ยวชาญ สร้างเครือข่าย', 'Ideas, experts and new connections'), 24, 333, 10, '#c9cdf5', { font: 'Kanit', align: 'left', max: 250 }),
      together(
        box(24, 352, 249, 42, '#ffc93c', { kind: 'roundrect', radius: 14 }),
        words(say('วัน… ที่ … เวลา 9.00–16.00 น.\nณ ชื่อสถานที่ · ลงทะเบียน www.example.com', '… … 9 a.m.–4 p.m.\nName of the venue · www.example.com'), 148.5, 373, 9.4, '#10154a', { font: 'Kanit', bold: true, max: 230 }),
      ),
    ],
  },
];
