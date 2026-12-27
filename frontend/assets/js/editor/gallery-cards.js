// Ready-made cards. See gallery-pages.js.

import { box, circle, frame, rule, shape, slot, together, words } from './gallery.js';
import { art, balloon, burst, confetti, corners, day, sprig } from './gallery-parts.js';

export const CARDS = [
  // ── birthday ──
  {
    id: 'birthday-1', unit: 'mm', w: 105, h: 148, page: '#fff4d6',
    draw: ({ say }) => [
      confetti([[12, 16, 3, 0], [22, 62, 2.4, 1], [90, 14, 2.6, 2], [96, 58, 3.2, 0], [9, 92, 2.6, 2], [96, 96, 2.4, 1], [12, 132, 3, 1], [93, 131, 3, 2], [52, 9, 2.4, 1], [30, 140, 2.2, 0], [76, 141, 2.4, 0]], ['#ff6b6b', '#4dabf7', '#ffc233']),
      balloon(33, 33, 21, '#4dabf7', 18), balloon(72, 31, 21, '#ffc233', 20), balloon(52.5, 26, 24, '#ff6b6b', 24),
      words(say('สุขสันต์\nวันเกิด', 'Happy\nBirthday'), 52.5, 90, 17.5, '#d6336c', { font: 'Mali', bold: true, lineHeight: 1.4, max: 82 }),
      words(say('ขอให้มีความสุขมาก ๆ ในทุกวัน', 'Wishing you a wonderful year'), 52.5, 121, 5.6, '#5c4b37', { font: 'Mali', max: 88 }),
      words(say('ด้วยรักจาก …', 'With love, …'), 52.5, 132, 4.6, '#8a7355', { font: 'Mali', max: 60 }),
    ],
  },
  {
    id: 'birthday-2', unit: 'mm', w: 105, h: 148, page: '#fdeaf1',
    draw: ({ say }) => [
      art('art-blob', 56, 54, 104, '#f8c3d3'), art('art-burst', 16, 20, 17, '#e0a526'), art('art-burst', 91, 90, 12, '#e0a526'),
      slot(52.5, 57, 60, 76, { slot: 'person', mask: 'arch', border: 2, borderColor: '#ffffff' }),
      art('art-flower', 25, 91, 13, '#e2557f'), art('art-flower', 82, 22, 9, '#ffffff'),
      words(say('สุขสันต์วันเกิด', 'Happy Birthday'), 52.5, 113, 11.5, '#b4235a', { font: 'Charm', bold: true, max: 88 }),
      words(say('ชื่อเจ้าของวันเกิด', 'Name here'), 52.5, 126, 5.6, '#5c2a3c', { font: 'Kanit', bold: true, max: 80 }),
      words(say('ขอให้มีแต่รอยยิ้มและความสุขในทุก ๆ วัน', 'Wishing you smiles and joy every day'), 52.5, 135.5, 3.9, '#8a4a61', { font: 'Kanit', max: 86 }),
    ],
  },
  {
    id: 'birthday-3', unit: 'mm', w: 105, h: 148, page: ['#1b2a4e', '#0a1022', 160],
    draw: ({ say }) => [
      art('art-burst', 20, 24, 26, '#e8c26a'), art('art-burst', 88, 18, 18, '#c98aa0'), art('art-burst', 92, 72, 12, '#e8c26a'), art('art-burst', 12, 76, 11, '#c98aa0'),
      confetti([[44, 12, 1.2, 0], [60, 24, 1, 1], [36, 42, 1, 1], [72, 44, 1.3, 0], [98, 46, 1, 1], [7, 50, 1.1, 0]], ['#e8c26a', '#ffffff']),
      together(
        ...[44, 52.5, 61].map((x) => art('art-candle', x, 57, 4.6, '#f7e3ad')),
        box(37, 64, 31, 14, '#f3d9dd', { kind: 'roundrect', radius: 14 }), box(37, 66, 31, 4, '#c98aa0'),
        box(29, 77, 47, 17, '#f7e9e2', { kind: 'roundrect', radius: 12 }), box(29, 80, 47, 4, '#e8c26a'),
        box(23, 93, 59, 2.4, '#e8c26a', { kind: 'roundrect', radius: 100 }),
      ),
      words(say('สุขสันต์วันเกิด', 'Happy Birthday'), 52.5, 110, 11, '#ffffff', { font: 'Kanit', bold: true, max: 88 }),
      words(say('ขอให้ปีนี้เป็นปีที่ดีที่สุดของคุณ', 'May this be your best year yet'), 52.5, 122, 5, '#e8c26a', { font: 'Kanit', max: 86 }),
      words(say('จาก …', 'From …'), 52.5, 134, 4.2, '#aab4cf', { font: 'Kanit', max: 60 }),
    ],
  },
  // ── thanks ──
  {
    id: 'thanks-1', unit: 'mm', w: 152, h: 102, page: '#f4f1e8',
    draw: ({ say }) => [
      sprig(7, 97, 50, -72, '#6b9080'), sprig(17, 98, 32, -30, '#a4c3b2', 4),
      sprig(145, 5, 50, 108, '#6b9080'), sprig(135, 4, 32, 150, '#a4c3b2', 4),
      words(say('ขอบคุณ', 'Thank You'), 76, 46, 27, '#2f5d50', { font: 'Charm', bold: true, max: 88 }),
      rule(62, 68, 90, 68, '#c9a227', 0.6),
      words(say('สำหรับน้ำใจและความช่วยเหลือ', 'for your kindness and support'), 76, 77, 5.8, '#44584f', { font: 'Sarabun', max: 92 }),
    ],
  },
  {
    id: 'thanks-2', unit: 'mm', w: 152, h: 102, page: '#fffaf5',
    draw: ({ say }) => [
      together(box(0, 0, 54, 102, '#ff7a59'), circle(0, 102, 58, '#ff9478'), circle(54, 0, 40, '#ffb59f')),
      art('art-flower', 27, 40, 28, '#ffffff'), art('art-branch', 27, 78, 13, '#fff1ea'),
      words(say('ขอบคุณ\nจากใจ', 'Thank\nyou'), 64, 38, 17, '#22313f', { font: 'Kanit', bold: true, align: 'left', lineHeight: 1.3, max: 78 }),
      rule(64, 63, 78, 63, '#ff7a59', 1.1),
      words(say('ทุกกำลังใจของคุณมีความหมาย\nกับเราเสมอ', 'Your support means\nthe world to us'), 64, 75, 5, '#5b6875', { font: 'Kanit', align: 'left', max: 78 }),
      words(say('ชื่อร้านหรือชื่อผู้ส่ง', 'Your name'), 64, 91, 4, '#ff7a59', { font: 'Kanit', bold: true, align: 'left', max: 78 }),
    ],
  },
  {
    id: 'thanks-3', unit: 'mm', w: 152, h: 102, page: '#f2efe9',
    draw: ({ say }) => [
      slot(37, 51, 58, 86, { mask: 'arch' }),
      art('art-corner-line', 137, 15, 20, '#a68a5b', { rot: 90 }), art('art-corner-line', 137, 87, 20, '#a68a5b', { rot: 180 }),
      words(say('ขอบคุณ', 'Thank You'), 108, 37, 20, '#4a3f2f', { font: 'Charm', bold: true, max: 66 }),
      art('art-divider', 108, 54, 40, '#a68a5b'),
      words(say('ที่มาร่วมสร้างความทรงจำ\nในวันสำคัญของเรา', 'for sharing\nour special day'), 108, 66, 5, '#6b5d48', { max: 62 }),
      words(say('ชื่อผู้ส่ง · วันที่', 'Names · Date'), 108, 83, 3.8, '#a68a5b', { bold: true, max: 50 }),
    ],
  },
  // ── newyear ──
  {
    id: 'newyear-1', unit: 'mm', w: 152, h: 102, page: ['#0b1f4b', '#4a1d6e', 135],
    draw: ({ say, year }) => [
      burst(26, 26, 17, '#ffd76a', 16), burst(128, 24, 14, '#ff8fab', 14), burst(136, 74, 10, '#7bdff2'), burst(16, 76, 9, '#ff8fab'),
      confetti([[52, 10, 1.2, 0], [98, 12, 1, 1], [70, 7, 0.9, 1], [44, 92, 1.1, 0], [108, 94, 1.2, 1], [146, 48, 1, 0], [6, 52, 1, 1]], ['#ffd76a', '#ffffff']),
      words(say('สวัสดีปีใหม่', 'Happy New Year'), 76, 31, 13, '#ffffff', { font: 'Kanit', bold: true, max: 62 }),
      words(year, 76, 56, 34, '#ffd76a', { font: 'Kanit', bold: true, lineHeight: 1.1 }),
      words(say('ขอให้ปีนี้เป็นปีที่ดีของคุณและครอบครัว', 'Health, joy and good fortune to you and yours'), 76, 81, 5.4, '#e6e0ff', { font: 'Sarabun', max: 86 }),
    ],
  },
  {
    id: 'newyear-2', unit: 'mm', w: 152, h: 102, page: '#8f1d22',
    draw: ({ say, year }) => [
      art('art-corner', 18, 18, 26, '#e5bf6b'), art('art-corner', 134, 18, 26, '#e5bf6b', { rot: 90 }),
      art('art-corner', 134, 84, 26, '#e5bf6b', { rot: 180 }), art('art-corner', 18, 84, 26, '#e5bf6b', { rot: 270 }),
      slot(48, 51, 56, 64, { border: 1.6, borderColor: '#e5bf6b' }),
      words(say('สวัสดีปีใหม่', 'Happy New Year'), 109, 33, 11.5, '#fff4d9', { font: 'Charm', bold: true, max: 56 }),
      words(year, 109, 53, 21, '#e5bf6b', { font: 'Kanit', bold: true, lineHeight: 1.1, max: 58 }),
      words(say('สุข สมหวัง ร่ำรวย\nสุขภาพแข็งแรงตลอดปี', 'Health, wealth\nand happiness'), 109, 71, 4.8, '#fbe3bf', { max: 50 }),
    ],
  },
  {
    id: 'newyear-3', unit: 'mm', w: 152, h: 102, page: '#fff7e8',
    draw: ({ say, year }) => [
      art('art-rays', 76, 51, 190, '#ffe9bd'),
      ...[...year].map((c, i) => together(
        circle(37 + i * 26, 44, 25, ['#ff6b5e', '#1fa89b', '#ffb52e', '#3d5a98'][i % 4]),
        words(c, 37 + i * 26, 44.5, 17, '#ffffff', { font: 'Kanit', bold: true, lineHeight: 1.1 }),
      )),
      words(say('สวัสดีปีใหม่', 'Happy New Year'), 76, 17, 9.6, '#3d3a50', { font: 'Mali', bold: true, max: 120 }),
      words(say('เริ่มต้นปีด้วยรอยยิ้ม โชคดีตลอดปี', 'Start the year with a smile'), 76, 73, 6, '#3d3a50', { font: 'Mali', bold: true, max: 126 }),
      words(say('ด้วยความปรารถนาดีจาก …', 'Best wishes from …'), 76, 87, 4.4, '#7a7488', { font: 'Mali', max: 110 }),
    ],
  },
  // ── wedding ──
  {
    id: 'wedding-1', unit: 'mm', w: 148, h: 210, page: '#fbf7f2',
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
  {
    id: 'wedding-2', unit: 'mm', w: 148, h: 210, page: '#f6f2ec',
    draw: ({ say }) => [
      art('art-branch', 18, 70, 27, '#a9b8a0', { rot: -8 }), art('art-branch', 130, 70, 27, '#a9b8a0', { rot: 8 }),
      shape('arch', 74, 64, 84, 104, '#f6f2ec', { fillOn: false, stroke: '#b9975b', strokeWidth: 0.5 }),
      slot(74, 65, 77, 98, { mask: 'arch' }),
      words(say('เรียนเชิญร่วมงานมงคลสมรส', 'We are getting married'), 74, 126, 5.2, '#7b6a50', { font: 'Kanit', max: 116 }),
      words(say('เจ้าสาว  &  เจ้าบ่าว', 'Bride  &  Groom'), 74, 142, 13, '#5a6b52', { font: 'Charm', bold: true, max: 124 }),
      together(
        words(say('วันเสาร์', 'Saturday'), 43, 166, 5, '#5b5040', { font: 'Kanit', max: 34 }),
        rule(61, 159, 61, 173, '#b9975b', 0.4), rule(87, 159, 87, 173, '#b9975b', 0.4),
        words('14', 74, 166, 13, '#b9975b', { font: 'Kanit', bold: true, lineHeight: 1.1 }),
        words(say('กุมภาพันธ์', 'February'), 106, 166, 5, '#5b5040', { font: 'Kanit', max: 34 }),
      ),
      words(say('พิธีสงฆ์ 07.00 น. · รับประทานอาหาร 18.00 น.\nณ ชื่อสถานที่จัดงาน', 'Ceremony 4 p.m. · Dinner 6 p.m.\nName of the venue'), 74, 189, 4.8, '#6d6250', { font: 'Kanit', max: 120 }),
    ],
  },
  {
    id: 'wedding-3', unit: 'mm', w: 148, h: 210, page: '#1f3a32',
    draw: ({ say }) => [
      frame(7, 7, 134, 196, '#d3b16d', 0.6),
      ...corners('art-corner-leaf', 148, 210, 11, 34, '#d3b16d'),
      art('art-ring-lace', 74, 62, 54, '#d3b16d'),
      words(say('ก & ข', 'A & B'), 74, 62, 11, '#f5ead0', { font: 'Charm', bold: true, max: 32 }),
      words(say('ขอเรียนเชิญร่วมเป็นเกียรติในงานมงคลสมรส', 'You are invited to the wedding of'), 74, 100, 5, '#e3d6b6', { max: 118 }),
      words(say('ชื่อเจ้าสาว  และ  ชื่อเจ้าบ่าว', 'Bride  and  Groom'), 74, 120, 11, '#ffffff', { font: 'Charm', bold: true, max: 118 }),
      art('art-divider', 74, 135, 50, '#d3b16d'),
      words(say('วันเสาร์ที่ … เดือน … พ.ศ. …', 'Saturday, … …'), 74, 148, 6.2, '#f5ead0', { bold: true, max: 116 }),
      words(say('เวลา 18.00 น.\nณ ห้องจัดเลี้ยง ชื่อสถานที่', 'at 6 p.m.\nThe Ballroom, name of the venue'), 74, 162, 5, '#e3d6b6', { max: 96 }),
    ],
  },
  // ── funeral ──
  {
    id: 'funeral-1', unit: 'px', w: 1080, h: 1350, page: '#ffffff',
    draw: ({ say }) => [
      ...corners('art-corner', 1080, 1350, 36, 250, '#1c1c1c'),
      art('art-ring', 540, 258, 440, '#1c1c1c'),
      slot(540, 258, 276, 276, { slot: 'person', mask: 'ellipse' }),
      words(say('กำหนดการสวดพระอภิธรรมและฌาปนกิจศพ', 'In loving memory of'), 540, 516, 46, '#1c1c1c', { bold: true, max: 860 }),
      words(say('คุณแม่ชื่อ นามสกุล', 'Full Name'), 540, 624, 72, '#1c1c1c', { font: 'Charm', bold: true, max: 860 }),
      words(say('ณ วัด … ศาลา …  แขวง …  เขต …  จังหวัด …', 'Name of the church, town'), 540, 706, 36, '#4a4a4a', { max: 860 }),
      art('art-divider', 540, 762, 330, '#1c1c1c'),
      day(540, 816, 1, say('วัน… ที่ … เดือน …', 'Friday, …'), [
        say('เวลา 16.00 น.  พิธีรดน้ำศพ', '6 p.m.  Viewing'), say('เวลา 18.00 น.  สวดพระอภิธรรม', '7 p.m.  Evening prayers')], '#1c1c1c', '#4a4a4a'),
      day(540, 988, 1, say('วัน… ที่ … ถึง วัน… ที่ …', 'Saturday, …'), [say('เวลา 18.00 น.  สวดพระอภิธรรม', '10 a.m.  Funeral service')], '#1c1c1c', '#4a4a4a'),
      day(540, 1108, 1, say('วัน… ที่ … เดือน …', 'Afterwards'), [say('เวลา 15.30 น.  พิธีฌาปนกิจศพ', 'Reception at the family home')], '#1c1c1c', '#4a4a4a'),
      words(say('ขออภัยหากมิได้เรียนเชิญด้วยตนเอง', 'All who knew them are welcome'), 540, 1240, 32, '#6b6b6b', { max: 520 }),
    ],
  },
  {
    id: 'funeral-2', unit: 'mm', w: 148, h: 210, page: '#fffdf8',
    draw: ({ say }) => [
      frame(6, 6, 136, 198, '#b8944a', 0.5), ...corners('art-corner-leaf', 148, 210, 9, 40, '#b8944a'),
      shape('ellipse', 74, 62, 62, 76, '#fffdf8', { fillOn: false, stroke: '#b8944a', strokeWidth: 0.5 }),
      slot(74, 62, 57, 71, { slot: 'person', mask: 'ellipse', border: 1, borderColor: '#b8944a' }),
      words(say('ด้วยความอาลัยยิ่ง', 'In Loving Memory'), 74, 113, 11, '#8a6a2a', { font: 'Charm', bold: true, max: 116 }),
      words(say('คุณพ่อชื่อ นามสกุล', 'Full Name'), 74, 130, 9, '#3b3327', { bold: true, max: 116 }),
      words(say('ชาตะ  … … พ.ศ. …\nมรณะ  … … พ.ศ. …\nสิริรวมอายุ … ปี', 'Born  … … …\nPassed away  … … …\nAged …'), 74, 149, 5.2, '#5b5040', { lineHeight: 1.5, max: 110 }),
      art('art-divider', 74, 166, 44, '#b8944a'),
      words(say('ชีวิตเป็นของเราเพียงชั่วคราว\nความดีที่ทำไว้จะอยู่ตลอดไป', 'Those we love\nnever truly leave us'), 74, 179, 5, '#8a6a2a', { italic: true, max: 80 }),
    ],
  },
  {
    id: 'funeral-3', unit: 'px', w: 1080, h: 1350, page: ['#ffffff', '#ddd0ee', 180],
    draw: ({ say }) => [
      art('art-bloom', 60, 60, 420, '#ebe2f6'), art('art-bloom', 1030, 420, 360, '#ebe2f6'),
      art('art-wreath', 540, 262, 450, '#7a5aa6'),
      slot(540, 262, 316, 316, { slot: 'person', mask: 'ellipse', border: 8, borderColor: '#ffffff' }),
      words(say('น้อมส่งดวงวิญญาณสู่สุคติ', 'Forever in our hearts'), 540, 532, 54, '#6b4a99', { font: 'Charm', bold: true, max: 880 }),
      words(say('คุณยายชื่อ นามสกุล', 'Full Name'), 540, 641, 66, '#33244d', { bold: true, max: 900 }),
      words(say('อายุ … ปี', 'Aged …'), 540, 714, 38, '#6b5a85', { max: 600 }),
      box(90, 760, 900, 440, '#ffffff', { kind: 'roundrect', radius: 12, opacity: 0.85 }),
      words(say('ณ วัด … ศาลา …', 'Name of the church, town'), 540, 814, 40, '#33244d', { bold: true, max: 820 }),
      ...[
        [say('วัน… ที่ …', 'Friday, …'), say('16.00 น.  รดน้ำศพ', '6 p.m.  Viewing')],
        [say('วัน… – วัน…', 'Saturday, …'), say('18.30 น.  สวดพระอภิธรรม', '10 a.m.  Funeral service')],
        [say('วัน… ที่ …', 'Saturday, …'), say('16.00 น.  ฌาปนกิจ', '12 noon  Reception')],
      ].map(([when, what], i) => together(
        rule(140, 872 + i * 105, 940, 872 + i * 105, '#d9cbec', 3),
        words(when, 150, 925 + i * 105, 38, '#6b4a99', { bold: true, align: 'left', max: 330 }),
        words(what, 500, 925 + i * 105, 38, '#33244d', { align: 'left', max: 430 }),
      )),
      words(say('ขออภัยหากมิได้เรียนเชิญด้วยตนเอง', 'All who knew them are welcome'), 540, 1262, 34, '#6b5a85', { max: 860 }),
    ],
  },
  {
    id: 'funeral-4', unit: 'px', w: 1080, h: 1350, page: ['#2b2d31', '#0e0f11', 180],
    draw: ({ say }) => [
      shape('arch', 540, 430, 520, 660, '#0e0f11', { fillOn: false, stroke: '#8d9097', strokeWidth: 3 }),
      slot(540, 440, 470, 600, { slot: 'person', mask: 'arch' }),
      art('art-ribbon', 160, 190, 100, '#d5d7db'),
      art('art-candle', 158, 690, 44, '#e9e2cf'), art('art-candle', 922, 690, 44, '#e9e2cf'),
      art('art-bloom', 300, 760, 150, '#f3f3f1'), art('art-bloom', 420, 790, 100, '#cfd1d4'), art('art-bloom', 780, 760, 150, '#f3f3f1'), art('art-bloom', 660, 790, 100, '#cfd1d4'),
      words(say('ด้วยรักและอาลัย', 'Rest in peace'), 540, 930, 82, '#ffffff', { font: 'Charm', bold: true, max: 880 }),
      words(say('คุณชื่อ นามสกุล', 'Full Name'), 540, 1050, 56, '#ffffff', { bold: true, max: 880 }),
      words('… – …', 540, 1124, 38, '#a9adb5', { max: 600 }),
      words(say('ขอแสดงความเสียใจกับครอบครัว\nและขอให้ดวงวิญญาณไปสู่สุคติ', 'Our deepest condolences\nto the family'), 540, 1226, 38, '#cfd1d4', { max: 880 }),
    ],
  },
  {
    id: 'funeral-5', unit: 'mm', w: 105, h: 148, page: '#f4f5f1',
    draw: ({ say }) => [
      circle(52.5, 46, 74, '#e6e9e0'), art('art-lotus', 52.5, 45, 62, '#7f917f'),
      words(say('กราบขอบพระคุณ', 'With gratitude'), 52.5, 85, 10.5, '#3f4f42', { font: 'Charm', bold: true, max: 88 }),
      words(say('ที่ให้เกียรติมาร่วมงานฌาปนกิจศพ', 'Thank you for joining us to remember'), 52.5, 99, 4.5, '#5d6b5f', { max: 88 }),
      words(say('คุณพ่อชื่อ นามสกุล', 'Full Name'), 52.5, 108, 6.4, '#3f4f42', { bold: true, max: 88 }),
      art('art-divider', 52.5, 116, 36, '#a3b09f'),
      words(say('หากมีสิ่งใดขาดตกบกพร่อง\nเจ้าภาพขออภัยมา ณ ที่นี้', 'Your kindness has been\na comfort to us all'), 52.5, 125, 4, '#5d6b5f', { max: 88 }),
      words(say('ครอบครัว …', 'The … family'), 52.5, 138, 4.2, '#7f917f', { bold: true, max: 80 }),
    ],
  },
  // ── ordination ──
  {
    id: 'ordination-1', unit: 'mm', w: 148, h: 210, page: '#fff6d8',
    draw: ({ say }) => [
      together(frame(6, 6, 136, 198, '#c78a12', 1.4), frame(9, 9, 130, 192, '#c78a12', 0.4)),
      ...corners('art-corner', 148, 210, 12, 32, '#c78a12'),
      art('art-ring', 74, 48, 66, '#c78a12'), slot(74, 48, 41, 41, { slot: 'person', mask: 'ellipse' }),
      words(say('ขอเรียนเชิญร่วมเป็นเกียรติในพิธี', 'You are invited to the'), 74, 85.5, 5.4, '#6b4a12', { max: 112 }),
      words(say('บรรพชาอุปสมบท', 'Ordination Ceremony'), 74, 102, 12, '#a8650a', { font: 'Charm', bold: true, max: 116 }),
      words(say('นาค ชื่อ นามสกุล', 'of Full Name'), 74, 119, 8.2, '#4a3208', { bold: true, max: 116 }),
      words(say('บุตรของ คุณพ่อ … และ คุณแม่ …', 'son of Mr … and Mrs …'), 74, 128, 5, '#6b4a12', { max: 116 }),
      art('art-divider', 74, 137, 46, '#c78a12'),
      words(say('วัน… ที่ … เดือน … พ.ศ. …', 'Sunday, … …'), 74, 147, 6.2, '#a8650a', { bold: true, max: 112 }),
      words(say('09.00 น.  ปลงผมนาค\n13.00 น.  แห่นาครอบอุโบสถ\n14.00 น.  พิธีอุปสมบท', '9 a.m.  Hair-shaving\n1 p.m.  Procession\n2 p.m.  Ordination'), 74, 163, 5, '#4a3208', { lineHeight: 1.5, max: 100 }),
      words(say('ณ วัด … จังหวัด …', 'Name of the temple'), 74, 181, 5.4, '#6b4a12', { bold: true, max: 74 }),
    ],
  },
  {
    id: 'ordination-2', unit: 'px', w: 1080, h: 1350, page: ['#f7a531', '#d9601a', 165],
    draw: ({ say }) => [
      art('art-rays', 540, 420, 1500, '#ffc65c', { opacity: 0.35 }),
      shape('arch', 540, 385, 540, 620, '#fff3d6', {}), slot(540, 395, 490, 580, { slot: 'person', mask: 'arch' }),
      art('art-lotus', 270, 660, 230, '#fff3d6'), art('art-lotus', 810, 660, 230, '#fff3d6'),
      words(say('ขอเชิญร่วมงานอุปสมบท', 'Ordination ceremony of'), 540, 790, 56, '#fff3d6', { font: 'Kanit', max: 900 }),
      words(say('นาค ชื่อ นามสกุล', 'Full Name'), 540, 890, 92, '#ffffff', { font: 'Kanit', bold: true, max: 920 }),
      box(110, 975, 860, 270, '#7a2f0c', { kind: 'roundrect', radius: 14, opacity: 0.88 }),
      words(say('วันอาทิตย์ที่ … เดือน …', 'Sunday, …'), 540, 1032, 50, '#ffd27a', { font: 'Kanit', bold: true, max: 780 }),
      words(say('แห่นาค 13.00 น. · อุปสมบท 14.00 น.\nณ วัด … จังหวัด …', 'Procession 1 p.m. · Ordination 2 p.m.\nName of the temple'), 540, 1146, 42, '#ffffff', { font: 'Kanit', max: 780 }),
    ],
  },
  {
    id: 'ordination-3', unit: 'mm', w: 148, h: 210, page: '#fbf8f1',
    draw: ({ say }) => [
      circle(74, 48, 74, '#f8e3b4'), art('art-lotus', 74, 48, 72, '#cf8a1d'),
      words(say('งานอุปสมบท', 'Ordination'), 74, 102, 15, '#7a4b0c', { font: 'Charm', bold: true, max: 120 }),
      rule(62, 118, 86, 118, '#cf8a1d', 0.7),
      words(say('นาค ชื่อ นามสกุล', 'Full Name'), 74, 129, 8.4, '#3d3425', { font: 'Kanit', bold: true, max: 120 }),
      words(say('บุตรของ คุณพ่อ … และ คุณแม่ …', 'son of Mr … and Mrs …'), 74, 140, 5, '#7b6f5a', { font: 'Kanit', max: 120 }),
      together(
        box(18, 152, 54, 34, '#ffffff', { kind: 'roundrect', radius: 12 }), box(76, 152, 54, 34, '#ffffff', { kind: 'roundrect', radius: 12 }),
        words(say('วันเวลา', 'When'), 45, 159, 4, '#cf8a1d', { font: 'Kanit', bold: true, max: 46 }),
        words(say('วัน… ที่ …\nเวลา 14.00 น.', 'Sunday, …\n2 p.m.'), 45, 173, 5, '#3d3425', { font: 'Kanit', max: 46 }),
        words(say('สถานที่', 'Where'), 103, 159, 4, '#cf8a1d', { font: 'Kanit', bold: true, max: 46 }),
        words(say('วัด …\nจังหวัด …', 'Temple …\nTown …'), 103, 173, 5, '#3d3425', { font: 'Kanit', max: 46 }),
      ),
      words(say('ขออนุโมทนาบุญกับทุกท่านที่มาร่วมงาน', 'We rejoice in your presence'), 74, 197, 4.4, '#7b6f5a', { font: 'Kanit', max: 120 }),
    ],
  },
];
