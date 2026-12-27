// Ready-made pictures for the screen. See gallery-pages.js.

import { box, circle, frame, rule, shape, slot, together, words } from './gallery.js';
import { art, button, sprig } from './gallery-parts.js';

export const POSTS = [
  // ── promo ──
  {
    id: 'promo-1', unit: 'px', w: 1080, h: 1080, page: ['#6d28d9', '#db2777', 135],
    draw: ({ say }) => [
      circle(960, 130, 420, '#ffffff', { opacity: 0.12 }), circle(90, 980, 340, '#ffffff', { opacity: 0.1 }),
      words(say('โปรโมชันพิเศษ', 'SPECIAL OFFER'), 540, 190, 74, '#fde68a', { font: 'Kanit', bold: true, max: 900 }),
      words(say('ซื้อ 1 แถม 1', 'Buy 1\nGet 1 Free'), 540, 440, 190, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1.1, max: say(940, 700) }),
      words(say('เฉพาะสินค้าที่ร่วมรายการ\nวันนี้ถึงสิ้นเดือน', 'On selected items\nuntil the end of the month'), 540, 690, 54, '#fce7f3', { font: 'Kanit', max: 900 }),
      button(say('สั่งซื้อทางแชตได้เลย', 'Message us to order'), 540, 890, 660, 124, 56, '#fde68a', '#5b1a7a'),
    ],
  },
  {
    id: 'promo-2', unit: 'px', w: 1080, h: 1080, page: '#fbe9dd',
    draw: ({ say }) => [
      box(560, 0, 520, 1080, '#e07a5f'), circle(560, 540, 780, '#f2b8a0'),
      slot(560, 540, 620, 620, { mask: 'ellipse', border: 16, borderColor: '#ffffff' }),
      words(say('มาใหม่', 'New in'), 70, 110, 60, '#e07a5f', { font: 'Kanit', bold: true, align: 'left', max: 420 }),
      words(say('ชื่อสินค้า', 'Product'), 70, 200, 96, '#3d405b', { font: 'Kanit', bold: true, align: 'left', max: 480 }),
      together(circle(870, 820, 270, '#3d405b'), words(say('ราคา', 'only'), 870, 760, 44, '#f4f1de', { font: 'Kanit' }), words('฿290', 870, 838, 92, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1.1, max: 220 })),
      words(say('สั่งซื้อทางแชต\nหรือ www.example.com', 'Message us or\nwww.example.com'), 70, 955, 44, '#3d405b', { font: 'Kanit', align: 'left', max: 480 }),
    ],
  },
  {
    id: 'promo-3', unit: 'px', w: 1080, h: 1080, page: ['#12002e', '#3a0a5e', 150],
    draw: ({ say }) => [
      art('art-rays', 540, 500, 1700, '#5b1a94', { opacity: 0.4 }),
      frame(60, 60, 960, 960, '#ff2e93', 8, { kind: 'roundrect', radius: 8 }), frame(82, 82, 916, 916, '#21e6ff', 3, { kind: 'roundrect', radius: 7 }),
      words('FLASH SALE', 540, 250, 128, '#21e6ff', { font: 'Kanit', bold: true, max: 800 }),
      words('1.1', 540, 500, 330, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1, max: 700 }),
      words(say('ลดแรงวันเดียวเท่านั้น', 'One day only'), 540, 730, 74, '#ffe14d', { font: 'Kanit', bold: true, max: 800 }),
      button(say('เริ่มเที่ยงคืนนี้', 'Starts at midnight'), 540, 880, 560, 116, 54, '#ff2e93', '#ffffff'),
    ],
  },
  // ── quote ──
  {
    id: 'quote-1', unit: 'px', w: 1080, h: 1080, page: '#e9efe6',
    draw: ({ say }) => [
      frame(60, 60, 960, 960, '#7a9a82', 5),
      words('“', 540, 290, 330, '#7a9a82', { font: 'Charm', bold: true, lineHeight: 1 }),
      words(say('วันนี้อาจไม่ง่าย\nแต่ทุกก้าวเล็ก ๆ\nพาเราไปได้ไกล', 'Small steps\nevery day\ngo a long way'), 540, 540, 100, '#2f4637', { font: 'Mali', bold: true, lineHeight: 1.45, max: 840 }),
      rule(470, 800, 610, 800, '#7a9a82', 6),
      words(say('ชื่อเพจของคุณ', '@yourpage'), 540, 870, 46, '#5b7563', { font: 'Mali', max: 760 }),
    ],
  },
  {
    id: 'quote-2', unit: 'px', w: 1080, h: 1080, page: '#1d2b2a',
    draw: ({ say }) => [
      slot(540, 300, 1080, 600),
      circle(150, 600, 170, '#d8a657'), words('“', 150, 660, 200, '#1d2b2a', { font: 'Charm', bold: true, lineHeight: 1 }),
      words(say('ความสุขเล็ก ๆ\nอยู่รอบตัวเราเสมอ', 'Happiness lives\nin the little things'), 80, 800, 78, '#ffffff', { font: 'Sriracha', align: 'left', lineHeight: 1.45, max: 920 }),
      words(say('ชื่อเพจของคุณ', '@yourpage'), 80, 965, 42, '#d8a657', { font: 'Kanit', align: 'left', max: 700 }),
    ],
  },
  {
    id: 'quote-3', unit: 'px', w: 1080, h: 1080, page: ['#ff9a8b', '#7b6cf6', 145],
    draw: ({ say }) => [
      circle(940, 180, 460, '#ffffff', { opacity: 0.16 }), art('art-dots', 170, 930, 170, '#ffffff', { opacity: 0.5 }),
      together(box(130, 230, 820, 600, '#ffffff', { kind: 'roundrect', radius: 9 }), shape('triangle', 270, 850, 90, 80, '#ffffff', { rot: 180 })),
      words(say('ทำวันนี้ให้ดี\nแล้วพรุ่งนี้\nจะขอบคุณเรา', 'Do it today.\nTomorrow you\nwill be glad.'), 540, 500, 96, '#3b2f73', { font: 'Kanit', bold: true, lineHeight: 1.4, max: 700 }),
      words(say('— ชื่อผู้พูด', '— Author'), 540, 745, 42, '#7b6cf6', { font: 'Kanit', max: 700 }),
      words(say('ชื่อเพจของคุณ', '@yourpage'), 990, 950, 42, '#ffffff', { font: 'Kanit', bold: true, align: 'right', max: 600 }),
    ],
  },
  // ── hiring ──
  {
    id: 'hiring-1', unit: 'px', w: 1080, h: 1350, page: '#f5f7fb',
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
    id: 'hiring-2', unit: 'px', w: 1080, h: 1350, page: '#eaf7f2',
    draw: ({ say }) => [
      art('art-blob', 800, 430, 740, '#1a936f'), slot(765, 440, 500, 690, { slot: 'person', mask: 'arch', border: 14, borderColor: '#ffffff' }),
      words(say('มาร่วม\nทีมกับเรา', 'Join\nour team'), 60, 230, 100, '#114b5f', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.25, max: 370 }),
      words(say('เปิดรับสมัคร', "We're hiring"), 60, 400, 48, '#1a936f', { font: 'Kanit', bold: true, align: 'left', max: 370 }),
      together(
        box(60, 850, 960, 300, '#ffffff', { kind: 'roundrect', radius: 14 }),
        words(say('ตำแหน่ง …', 'Job title …'), 110, 920, 66, '#114b5f', { font: 'Kanit', bold: true, align: 'left', max: 860 }),
        words(say('เงินเดือน … บาท · ทำงานจันทร์–ศุกร์\nมีโบนัส ประกันสังคม และวันลา', 'Salary … · Monday to Friday\nBonus, insurance and paid leave'), 110, 1045, 46, '#41616b', { font: 'Kanit', align: 'left', lineHeight: 1.5, max: 860 }),
      ),
      button(say('สมัครที่ name@example.com', 'Apply: name@example.com'), 540, 1240, 960, 110, 50, '#114b5f', '#ffffff'),
    ],
  },
  {
    id: 'hiring-3', unit: 'px', w: 1080, h: 1350, page: '#ffd23f',
    draw: ({ say }) => [
      circle(1000, 1260, 620, '#ffdf73'), art('art-burst', 890, 210, 260, '#1b1b1e'),
      words(say('ด่วน!', 'Wanted'), 80, 200, 96, '#1b1b1e', { font: 'Kanit', bold: true, align: 'left', max: 560 }),
      words(say('หาเพื่อน\nร่วมงาน', 'New\nteammate'), 80, 470, 176, '#1b1b1e', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.2, max: 920 }),
      ...[say('พนักงานขาย', 'Sales'), say('พนักงานบัญชี', 'Accounting'), say('พนักงานส่งของ', 'Delivery')].map((job, i) => together(
        box(80, 730 + i * 118, 700, 96, '#1b1b1e', { kind: 'roundrect', radius: 100 }),
        words(job, 130, 780 + i * 118, 50, '#ffd23f', { font: 'Kanit', bold: true, align: 'left', max: 420 }),
        words(say('2 อัตรา', '2 open'), 730, 780 + i * 118, 42, '#ffffff', { font: 'Kanit', align: 'right', max: 190 }),
      )),
      words(say('ทักแชต หรือโทร. 0x-xxx-xxxx', 'Message us or call 000 000 0000'), 80, 1200, 54, '#1b1b1e', { font: 'Kanit', bold: true, align: 'left', max: 920 }),
    ],
  },
  // ── story ──
  {
    id: 'story-1', unit: 'px', w: 1080, h: 1920, page: ['#fff1e0', '#ffc9a9', 180],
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
    id: 'story-2', unit: 'px', w: 1080, h: 1920, page: '#e9e3f5',
    draw: ({ say }) => [
      circle(1020, 300, 620, '#d5c8ee'), circle(40, 1500, 560, '#f7d6e0'),
      shape('arch', 540, 830, 820, 1060, '#ffffff', {}), slot(540, 846, 760, 1000, { mask: 'arch' }),
      art('art-branch', 118, 1200, 160, '#8f7bb8', { rot: -14 }), art('art-branch', 962, 1200, 160, '#8f7bb8', { rot: 14 }),
      words(say('ของใหม่มาแล้ว', 'Just arrived'), 540, 215, 76, '#4b3a73', { font: 'Mali', bold: true, max: 820 }),
      words(say('ชื่อสินค้าหรือคอลเลกชัน', 'Name of the collection'), 540, 1470, 74, '#4b3a73', { font: 'Mali', bold: true, max: 860 }),
      button(say('ดูเพิ่มเติม', 'See more'), 540, 1620, 460, 124, 58, '#4b3a73', '#ffffff'),
    ],
  },
  {
    id: 'story-3', unit: 'px', w: 1080, h: 1920, page: ['#0f2027', '#2c7a7b', 170],
    draw: ({ say }) => [
      art('art-ring-thin', 540, 860, 900, '#f6d365'), circle(540, 860, 720, '#ffffff', { opacity: 0.08 }),
      art('art-burst', 190, 420, 200, '#f6d365'), art('art-burst', 900, 1330, 170, '#f6d365'),
      words(say('อีกเพียง', 'Only'), 540, 640, 84, '#ffffff', { font: 'Kanit', max: 560 }),
      words('3', 540, 860, 380, '#f6d365', { font: 'Kanit', bold: true, lineHeight: 1 }),
      words(say('วันเท่านั้น', 'days left'), 540, 1080, 84, '#ffffff', { font: 'Kanit', max: 560 }),
      words(say('ชื่อกิจกรรมหรือโปรโมชัน', 'Name of the event'), 540, 1490, 76, '#ffffff', { font: 'Kanit', bold: true, max: 900 }),
      words(say('วันที่ … เวลา … น.', '… at …'), 540, 1600, 54, '#bfe3e0', { font: 'Kanit', max: 900 }),
    ],
  },
  // ── talk ──
  {
    id: 'talk-1', unit: 'px', w: 1920, h: 1080, page: ['#0f172a', '#1e3a5f', 120],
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
  {
    id: 'talk-2', unit: 'px', w: 1920, h: 1080, page: '#fff8ee',
    draw: ({ say }) => [
      box(1180, 0, 740, 1080, '#ff6f3c'), circle(1550, 560, 860, '#ff9a5a'),
      slot(1550, 620, 640, 920, { slot: 'person', mask: 'arch' }),
      words(say('สัมมนาออนไลน์', 'Live webinar'), 110, 170, 54, '#ff6f3c', { font: 'Kanit', bold: true, align: 'left', max: 900 }),
      words(say('หัวข้อที่อยากเล่า\nให้ทุกคนฟัง', 'A topic worth\nsharing'), 110, 400, 118, '#2b2d42', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.3, max: 980 }),
      words(say('ชื่อวิทยากร', 'Speaker Name'), 110, 640, 64, '#2b2d42', { font: 'Kanit', bold: true, align: 'left', max: 980 }),
      words(say('ตำแหน่ง บริษัท', 'Position, company'), 110, 720, 46, '#6c6f85', { font: 'Kanit', align: 'left', max: 980 }),
      button(say('วันพุธที่ … เวลา 19.00 น.', 'Wednesday, … 7 p.m.'), 460, 900, 700, 120, 52, '#2b2d42', '#ffffff'),
    ],
  },
  {
    id: 'talk-3', unit: 'px', w: 1920, h: 1080, page: ['#1a1446', '#5b2a86', 120],
    draw: ({ say }) => [
      art('art-dots', 180, 900, 220, '#ffffff', { opacity: 0.16 }), circle(1840, 80, 520, '#ffffff', { opacity: 0.07 }),
      words(say('เสวนา', 'Panel talk'), 960, 130, 56, '#ffcf5c', { font: 'Kanit', bold: true, max: 900 }),
      words(say('ชื่อหัวข้อการเสวนา', 'Title of the discussion'), 960, 245, 104, '#ffffff', { font: 'Kanit', bold: true, max: 1640 }),
      ...[0, 1, 2].map((i) => together(
        slot(480 + i * 480, 540, 330, 330, { slot: 'person', mask: 'ellipse', border: 10, borderColor: '#ffcf5c' }),
        words(say('ชื่อวิทยากร', 'Speaker'), 480 + i * 480, 770, 50, '#ffffff', { font: 'Kanit', bold: true, max: 420 }),
        words(say('ตำแหน่ง', 'Position'), 480 + i * 480, 832, 38, '#cbb9ea', { font: 'Kanit', max: 420 }),
      )),
      words(say('วันที่ … เวลา … น.  ·  www.example.com', '… at …  ·  www.example.com'), 960, 965, 50, '#ffcf5c', { font: 'Kanit', max: 1500 }),
    ],
  },
];
