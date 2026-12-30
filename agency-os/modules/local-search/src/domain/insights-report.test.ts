import type { AppError, Result } from '@agency-os/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_INSIGHTS_ROWS, readInsightsReport } from './insights-report.js';

const HEADER =
  'Store code,Business name,Address,Labels,"Google Search - Mobile","Google Search - Desktop","Google Maps - Mobile","Google Maps - Desktop",Calls,Messages,Bookings,Directions,Website clicks,Food orders,Food menu clicks,Hotel bookings';
/** The report's second line: the first four cells empty, then what each column means. */
const DESCRIPTION =
  ',,,,"People who viewed your profile on Google Search using a mobile device","Desktop searches","Mobile maps","Desktop maps","Calls","Messages","Bookings","Directions requests","Website clicks","Food orders","Food menu clicks","Hotel bookings"';
const ROW =
  '14102936934552325159,Example Nails,"A1, 2nd Floor, Example Mall",,1276,204,786,52,179,0,0,218,60,0,0,0';

const file = (...rows: string[]) => [HEADER, DESCRIPTION, ...rows].join('\n');

const messageOf = (result: Result<unknown, AppError>) =>
  result.ok ? undefined : result.error.message;

/** The header row a Thai account gets (the real report's column names). */
const THAI_HEADER =
  'รหัสร้านค้า,ชื่อธุรกิจ,ที่อยู่,ป้ายกำกับ,"google search - มือถือ","google search - เดสก์ท็อป","google maps - มือถือ","google maps - เดสก์ท็อป",การโทร,ข้อความ,การจอง,เส้นทาง,การคลิกในเว็บไซต์,คำสั่งซื้ออาหาร,การคลิกเมนูอาหาร,การจองโรงแรม';
/** The Thai description row: skipped like the English one. */
const THAI_DESCRIPTION =
  ',,,,"จํานวนผู้ที่ดู Business Profile ของคุณ","คอม","มือถือ","คอม","การโทร","ข้อความ","การจอง","เส้นทาง","เว็บไซต์","อาหาร","เมนู","โรงแรม"';

describe('readInsightsReport in Thai', () => {
  it('reads the report a Thai account downloads, the same as the English one', () => {
    const thai = readInsightsReport([THAI_HEADER, THAI_DESCRIPTION, ROW].join('\n'));
    const english = readInsightsReport(file(ROW));
    expect(thai.ok && english.ok).toBe(true);
    expect(thai.ok && thai.value).toEqual(english.ok && english.value);
  });

  it('reads Thai names written with the other form of the same vowel (ำ and ํา)', () => {
    const decomposed = THAI_HEADER.replaceAll('\u0e33', '\u0e4d\u0e32');
    const composed = THAI_HEADER.replaceAll('\u0e4d\u0e32', '\u0e33');
    for (const header of [decomposed, composed]) {
      expect(readInsightsReport([header, THAI_DESCRIPTION, ROW].join('\n')).ok).toBe(true);
    }
  });

  it('still refuses a report in a language it does not know', () => {
    const german = HEADER.replace('Calls', 'Anrufe');
    expect(messageOf(readInsightsReport([german, DESCRIPTION, ROW].join('\n')))).toContain(
      'unknown columns',
    );
  });

  it('refuses a Thai header that lacks a required column', () => {
    const header = THAI_HEADER.replace('การโทร,', '');
    const row = ROW.replace(',179', '');
    expect(messageOf(readInsightsReport([header, row].join('\n')))).toContain('calls');
  });
});

describe('readInsightsReport', () => {
  it('reads one business, skipping the description row', () => {
    const read = readInsightsReport(file(ROW));
    expect(read).toEqual({
      ok: true,
      value: [
        {
          row: 3,
          storeCode: '14102936934552325159',
          businessName: 'Example Nails',
          counts: {
            searchMobile: 1276,
            searchDesktop: 204,
            mapsMobile: 786,
            mapsDesktop: 52,
            calls: 179,
            messages: 0,
            bookings: 0,
            directions: 218,
            websiteClicks: 60,
          },
          ignored: [],
        },
      ],
    });
  });

  it('tolerates a byte-order mark, CRLF line ends and a trailing newline', () => {
    const text = `\uFEFF${[HEADER, DESCRIPTION, ROW].join('\r\n')}\r\n`;
    const read = readInsightsReport(text);
    expect(read.ok && read.value.map((row) => row.storeCode)).toEqual(['14102936934552325159']);
  });

  it('reads several businesses with their lines, and a file without a description row', () => {
    const second = ROW.replace('14102936934552325159', '2222').replace('Example Nails', 'Other');
    const withDescription = readInsightsReport(file(ROW, second));
    expect(withDescription.ok && withDescription.value.map((row) => row.row)).toEqual([3, 4]);
    const without = readInsightsReport([HEADER, ROW, second].join('\n'));
    expect(without.ok && without.value.map((row) => [row.row, row.storeCode])).toEqual([
      [2, '14102936934552325159'],
      [3, '2222'],
    ]);
  });

  it('is case- and order-insensitive about the header but needs every figure column', () => {
    const shuffled = [
      'calls,store code,google search - mobile,google search - desktop,google maps - mobile,google maps - desktop,messages,bookings,directions,website clicks',
      '5,77,1,2,3,4,0,0,6,7',
    ].join('\n');
    const read = readInsightsReport(shuffled);
    expect(read.ok && read.value[0]?.counts).toMatchObject({
      calls: 5,
      searchMobile: 1,
      websiteClicks: 7,
    });
    expect(read.ok && read.value[0]?.businessName).toBe('');
    expect(messageOf(readInsightsReport('store code,calls\n1,2'))).toContain('columns are missing');
  });

  it('refuses a header with an unknown column', () => {
    expect(messageOf(readInsightsReport(`${HEADER},Secret\n${DESCRIPTION},\n${ROW},1`))).toContain(
      'unknown columns',
    );
    expect(messageOf(readInsightsReport('rating,date\n5,2026-01-01'))).toContain('unknown columns');
  });

  it.each([
    ['a negative number', ROW.replace(',1276,', ',-1276,')],
    ['a decimal', ROW.replace(',1276,', ',12.5,')],
    ['text', ROW.replace(',1276,', ',many,')],
    ['an empty cell', ROW.replace(',1276,', ',,')],
    ['a spreadsheet formula', ROW.replace(',1276,', ',=1+1,')],
    ['a thousands separator', ROW.replace(',1276,', ',"1,276",')],
    ['a number past a billion', ROW.replace(',1276,', ',1000000001,')],
    ['a very long number', ROW.replace(',1276,', ',99999999999999999999,')],
  ])('refuses %s with its row', (_, row) => {
    const read = readInsightsReport(file(row));
    expect(read.ok).toBe(false);
    expect(read.ok ? undefined : read.error.details).toMatchObject({ row: 3 });
  });

  it('refuses a bad store code, a missing one and the same code twice', () => {
    expect(
      messageOf(readInsightsReport(file(ROW.replace('14102936934552325159', 'abc')))),
    ).toContain('store code');
    expect(messageOf(readInsightsReport(file(ROW.replace('14102936934552325159', ''))))).toContain(
      'store code',
    );
    expect(messageOf(readInsightsReport(file(`${'1'.repeat(41)}${ROW.slice(20)}`)))).toContain(
      'store code',
    );
    expect(messageOf(readInsightsReport(file(ROW, ROW)))).toContain('twice');
  });

  it('records food and hotel figures as ignored only when they are not zero', () => {
    const busy = ROW.replace(',0,0,0\n', '').replace(/,0,0,0$/u, ',4,0,2');
    const read = readInsightsReport(file(busy));
    expect(read.ok && read.value[0]?.ignored).toEqual([
      { column: 'food orders', value: 4 },
      { column: 'hotel bookings', value: 2 },
    ]);
    expect(messageOf(readInsightsReport(file(ROW.replace(/,0,0,0$/u, ',x,0,0'))))).toContain(
      '"food orders"',
    );
  });

  it('refuses an empty file, a header alone, a ragged row, bad quoting and too many rows', () => {
    expect(readInsightsReport('').ok).toBe(false);
    expect(messageOf(readInsightsReport(HEADER))).toContain('no data rows');
    expect(messageOf(readInsightsReport([HEADER, DESCRIPTION].join('\n')))).toContain(
      'no business row',
    );
    expect(readInsightsReport(file('1,2,3')).ok).toBe(false);
    expect(readInsightsReport(file('"unclosed')).ok).toBe(false);
    const many = Array.from({ length: MAX_INSIGHTS_ROWS + 1 }, (_, index) =>
      ROW.replace('14102936934552325159', String(index + 1)),
    );
    expect(messageOf(readInsightsReport(file(...many)))).toContain('more than 50 businesses');
    const limit = Array.from({ length: MAX_INSIGHTS_ROWS }, (_, index) =>
      ROW.replace('14102936934552325159', String(index + 1)),
    );
    expect(readInsightsReport(file(...limit)).ok).toBe(true);
  });

  it('refuses a file over one megabyte before reading it', () => {
    expect(messageOf(readInsightsReport(file(`${ROW},${'x'.repeat(1_048_576)}`)))).toContain(
      'larger',
    );
  });

  it('caps a hostile business name and keeps only the cleaned line', () => {
    const name = `Evil\n${'ก'.repeat(500)}`;
    const read = readInsightsReport(file(ROW.replace('Example Nails', `"${name}"`)));
    expect(read.ok && Array.from(read.value[0]?.businessName ?? '').length).toBe(200);
    expect(read.ok && read.value[0]?.businessName.startsWith('Evil ก')).toBe(true);
  });

  it('keeps every integer cell as the number it is', () => {
    fc.assert(
      fc.property(fc.array(fc.nat(1_000_000_000), { minLength: 9, maxLength: 9 }), (n) => {
        const cells = ['5', 'Name', 'Addr', '', ...n.map(String), '0', '0', '0'].join(',');
        const read = readInsightsReport(file(cells));
        expect(read.ok && Object.values(read.value[0]?.counts ?? {})).toEqual(n);
      }),
    );
  });
});
