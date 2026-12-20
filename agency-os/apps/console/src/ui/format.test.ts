import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatChange,
  formatDate,
  formatOnDay,
  formatDateTime,
  formatDay,
  formatMoney,
  formatNumber,
  formatPrice,
  formatScore,
  formatPostTime,
  formatTime,
  formatAgo,
  formatElapsed,
} from './format';

describe('formatting', () => {
  it('shows API timestamps in Thai time regardless of the server time zone', () => {
    // 17:30 UTC is 00:30 the next day in Bangkok.
    const formatted = formatDateTime('2026-12-01T17:30:00Z');
    expect(formatted).toContain('00:30');
    expect(formatted).toContain('2 ธ.ค.');
  });

  it.each([[undefined], ['not a date']])('shows "-" for %j', (value) => {
    expect(formatDateTime(value)).toBe('-');
  });

  it('groups thousands', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
  });

  it('formats minor units as a price with its unit', () => {
    expect(formatPrice({ amountMinor: 150_000, currency: 'THB', unit: 'ครั้ง' })).toBe(
      '1,500.00 THB / ครั้ง',
    );
  });

  it.each([
    [0.876, '88%'],
    [1.4, '100%'],
    [-0.2, '0%'],
  ])('shows similarity %f as %s', (score, expected) => {
    expect(formatScore(score)).toBe(expected);
  });

  it('shows booking times in Bangkok time and calendar days in Thai', () => {
    expect(formatTime('2026-12-07T02:30:00.000Z')).toBe('09:30');
    expect(formatTime('not a time')).toBe('-');
  });

  it('says how long ago something was, and how long it has run, in whole minutes', () => {
    const now = new Date('2026-12-20T03:16:30.000Z');
    expect(formatAgo('2026-12-20T03:16:00.000Z', now)).toBe('เมื่อสักครู่');
    expect(formatAgo('2026-12-20T03:10:00.000Z', now)).toBe('6 นาทีที่แล้ว');
    expect(formatAgo('2026-12-20T02:16:00.000Z', now)).toBe('1 ชั่วโมงที่แล้ว');
    expect(formatAgo('2026-12-20T01:11:00.000Z', now)).toBe('2 ชั่วโมง 5 นาทีที่แล้ว');
    // A server clock a little ahead of this one is still now.
    expect(formatAgo('2026-12-20T03:17:00.000Z', now)).toBe('เมื่อสักครู่');
    expect(formatAgo('not a time', now)).toBe('-');
    expect(formatElapsed('2026-12-20T03:16:00.000Z', now)).toBe('ผ่านไปไม่ถึงนาที');
    expect(formatElapsed('2026-12-20T03:10:00.000Z', now)).toBe('ผ่านไป 6 นาที');
    expect(formatElapsed('2026-12-20T01:46:00.000Z', now)).toBe('ผ่านไป 1 ชั่วโมง 30 นาที');
    expect(formatElapsed('2026-12-20T03:10:00.000Z', new Date(Number.NaN))).toBe('-');
  });

  it('says when a post goes out as people say it, in Bangkok time', () => {
    // 20 Dec 2026, 12:00 UTC is 19:00 the same day in Bangkok.
    expect(formatPostTime('2026-12-20T12:00:00.000Z')).toBe('วันอาทิตย์ที่ 20 ธันวาคม เวลา 19:00');
    // 18:30 UTC is already the next day in Bangkok.
    expect(formatPostTime('2026-12-20T18:30:00.000Z')).toBe('วันจันทร์ที่ 21 ธันวาคม เวลา 01:30');
    expect(formatPostTime('not a time')).toBe('-');
    expect(formatDay('2026-12-07')).toContain('7');
    expect(formatDay('2026-12-07')).toContain('จันทร์');
    expect(formatDay('nope')).toBe('nope');
  });

  it('formats money from minor units', () => {
    expect(formatMoney(350_050, 'THB')).toBe('3,500.50 THB');
  });

  it.each([
    [1234, undefined, '1,234'],
    [125050, 'THB', '1,250.50 THB'],
    [-5000, 'USD', '-50.00 USD'],
    [1500, 'JPY', '1,500 JPY'],
    [1500, 'XXQ', '15.00 XXQ'],
    [1500, 'X', '15.00 X'],
  ])('shows %d (%s) as %s', (value, currency, expected) => {
    expect(formatAmount(value, currency)).toBe(expected);
  });

  it.each([
    [12.5, '+12.5%'],
    [-40, '-40%'],
    [0, '0%'],
    [1234.56, '+1,234.6%'],
    [undefined, '-'],
  ])('shows a change of %s as %s', (pct, expected) => {
    expect(formatChange(pct)).toBe(expected);
  });

  it('shows a calendar date in Thai without shifting the day', () => {
    expect(formatDate('2026-11-23')).toBe('23 พ.ย. 2569');
    expect(formatDate('not a date')).toBe('not a date');
  });

  it('shows the Bangkok day of an instant', () => {
    // 19 Dec 20:00 UTC is already the 20th in Bangkok.
    expect(formatOnDay('2026-12-19T20:00:00.000Z')).toBe('20 ธ.ค. 2569');
    expect(formatOnDay('2026-12-19T05:40:59.051Z')).toBe('19 ธ.ค. 2569');
    expect(formatOnDay('not a date')).toBe('-');
  });
});
