import { describe, expect, it } from 'vitest';
import {
  isPlaceId,
  isStoreCode,
  MAX_STORE_CODE_CHARS,
  MAX_CATEGORIES,
  MAX_HOURS_ENTRIES,
  minutesOf,
  validateLocation,
  type LocationInput,
} from './location.js';

const PLACE = 'ChIJN1t_tDeuEmsRUsoyG83frY4';
const BASE: LocationInput = { name: 'Sonora สาขาลำปาง', placeId: PLACE };

function refusal(input: LocationInput) {
  const result = validateLocation(input);
  if (result.ok) throw new Error('expected a refusal');
  expect(result.error.code).toBe('VALIDATION_FAILED');
  return { message: result.error.message, field: result.error.details?.['field'] };
}

describe('isPlaceId', () => {
  it('accepts 10–200 letters, digits, _ or -', () => {
    expect(isPlaceId(PLACE)).toBe(true);
    expect(isPlaceId('a'.repeat(10))).toBe(true);
    expect(isPlaceId('a'.repeat(200))).toBe(true);
    expect(isPlaceId('Az09_-Az09')).toBe(true);
  });

  it.each(['a'.repeat(9), 'a'.repeat(201), 'ChIJ N1t_tDeu', 'ChIJ.N1t_tDeu', 'ChIJกN1t_tDeu'])(
    'refuses %j',
    (value) => {
      expect(isPlaceId(value)).toBe(false);
    },
  );
});

describe('isStoreCode', () => {
  it('accepts 1–40 digits', () => {
    expect(isStoreCode('1')).toBe(true);
    expect(isStoreCode('14102936934552325159')).toBe(true);
    expect(isStoreCode('9'.repeat(MAX_STORE_CODE_CHARS))).toBe(true);
  });

  it.each(['', '9'.repeat(MAX_STORE_CODE_CHARS + 1), '12 34', '12a', '-1', '1.5', '๑๒๓'])(
    'refuses %j',
    (value) => {
      expect(isStoreCode(value)).toBe(false);
    },
  );
});

describe('minutesOf', () => {
  it.each([
    ['00:00', 0],
    ['09:30', 570],
    ['23:59', 1439],
    ['24:00', 1440],
  ])('reads %s as %i minutes', (value, minutes) => {
    expect(minutesOf(value)).toBe(minutes);
  });

  it.each(['24:01', '25:00', '12:60', '9:30', '09:3', '0930', '09-30', 'ab:cd', '09:3a', ' 9:30'])(
    'refuses %j',
    (value) => {
      expect(minutesOf(value)).toBeUndefined();
    },
  );
});

describe('validateLocation store code', () => {
  it('keeps digits, treats blank as none and refuses anything else', () => {
    expect(validateLocation({ ...BASE, storeCode: '77' })).toMatchObject({
      ok: true,
      value: { storeCode: '77' },
    });
    expect(validateLocation({ ...BASE, storeCode: '  ' })).toMatchObject({
      ok: true,
      value: { storeCode: null },
    });
    expect(validateLocation({ ...BASE, storeCode: null })).toMatchObject({
      ok: true,
      value: { storeCode: null },
    });
    expect(refusal({ ...BASE, storeCode: 'ABC-1' })).toEqual({
      message: 'Invalid location: storeCode must be digits only, at most 40',
      field: 'storeCode',
    });
  });
});

describe('validateLocation', () => {
  it('cleans a listing and fills defaults', () => {
    expect(
      validateLocation({
        name: '  Sonora   สาขาลำปาง ',
        placeId: ` ${PLACE} `,
        storeCode: ' 14102936934552325159 ',
        mapsUrl: 'https://maps.google.com/?cid=1',
        reviewUrl: 'https://g.page/r/abc/review',
        address: ' 1 ถนน\nบุญวาทย์ ',
        categories: ['Solar installer', 'solar installer', 'Electrician'],
        hours: [
          { day: 'mon', opens: '08:00', closes: '12:00' },
          { day: 'mon', opens: '12:00', closes: '17:00' },
          { day: 'tue', opens: '08:00', closes: '24:00' },
        ],
        verified: true,
        managerAccess: true,
      }),
    ).toEqual({
      ok: true,
      value: {
        name: 'Sonora สาขาลำปาง',
        placeId: PLACE,
        storeCode: '14102936934552325159',
        mapsUrl: 'https://maps.google.com/?cid=1',
        reviewUrl: 'https://g.page/r/abc/review',
        address: '1 ถนน บุญวาทย์',
        categories: ['Solar installer', 'Electrician'],
        hours: [
          { day: 'mon', opens: '08:00', closes: '12:00' },
          { day: 'mon', opens: '12:00', closes: '17:00' },
          { day: 'tue', opens: '08:00', closes: '24:00' },
        ],
        verified: true,
        managerAccess: true,
      },
    });
    expect(validateLocation(BASE)).toEqual({
      ok: true,
      value: {
        name: 'Sonora สาขาลำปาง',
        placeId: PLACE,
        storeCode: null,
        mapsUrl: null,
        reviewUrl: null,
        address: null,
        categories: [],
        hours: [],
        verified: false,
        managerAccess: false,
      },
    });
  });

  it('accepts a Maps link instead of a place id', () => {
    expect(
      validateLocation({ name: 'Sonora', placeId: '  ', mapsUrl: 'https://maps.app.goo.gl/x' }),
    ).toMatchObject({ ok: true, value: { placeId: null, mapsUrl: 'https://maps.app.goo.gl/x' } });
  });

  it('needs a name and a way to find the listing on Google', () => {
    expect(refusal({ ...BASE, name: '  ' }).field).toBe('name');
    expect(refusal({ name: 'Sonora' })).toEqual({
      message: 'Invalid location: a listing needs a place id or a Google Maps link',
      field: 'placeId',
    });
    expect(refusal({ ...BASE, placeId: 'short' })).toEqual({
      message: 'Invalid location: placeId must be a Google place id',
      field: 'placeId',
    });
  });

  it('refuses links that are not https', () => {
    expect(refusal({ ...BASE, mapsUrl: 'http://maps.google.com' }).field).toBe('mapsUrl');
    expect(refusal({ ...BASE, reviewUrl: 'javascript:alert(1)' }).field).toBe('reviewUrl');
  });

  it('refuses a long address and too many or long categories', () => {
    expect(refusal({ ...BASE, address: 'ก'.repeat(501) }).field).toBe('address');
    const tooMany = Array.from({ length: MAX_CATEGORIES + 1 }, (_, i) => `c${String(i)}`);
    expect(refusal({ ...BASE, categories: tooMany }).field).toBe('categories');
    expect(refusal({ ...BASE, categories: ['x'.repeat(101)] }).field).toBe('categories');
  });

  it('refuses unknown days and backwards or malformed periods', () => {
    expect(
      refusal({ ...BASE, hours: [{ day: 'monday', opens: '08:00', closes: '17:00' }] }),
    ).toEqual({
      message: 'Invalid location: day must be one of mon, tue, wed, thu, fri, sat, sun',
      field: 'hours.day',
    });
    for (const period of [
      { day: 'mon', opens: '17:00', closes: '08:00' },
      { day: 'mon', opens: '08:00', closes: '08:00' },
      { day: 'mon', opens: '8:00', closes: '17:00' },
      { day: 'mon', opens: '08:00', closes: '25:00' },
    ]) {
      expect(refusal({ ...BASE, hours: [period] })).toEqual({
        message: 'Invalid location: each period is HH:MM to a later HH:MM',
        field: 'hours',
      });
    }
  });

  it('refuses overlapping periods on the same day, not touching ones', () => {
    const two = (a: [string, string], b: [string, string], dayB = 'mon') => ({
      ...BASE,
      hours: [
        { day: 'mon', opens: a[0], closes: a[1] },
        { day: dayB, opens: b[0], closes: b[1] },
      ],
    });
    expect(refusal(two(['08:00', '12:00'], ['11:59', '13:00']))).toEqual({
      message: 'Invalid location: periods on the same day overlap',
      field: 'hours',
    });
    expect(refusal(two(['10:00', '12:00'], ['08:00', '10:01'])).message).toContain('overlap');
    expect(validateLocation(two(['10:00', '12:00'], ['08:00', '10:00'])).ok).toBe(true);
    expect(validateLocation(two(['10:00', '12:00'], ['10:00', '12:00'], 'tue')).ok).toBe(true);
  });

  it('caps the number of periods', () => {
    const many = Array.from({ length: MAX_HOURS_ENTRIES + 1 }, (_, i) => ({
      day: 'sun',
      opens: `${String(i).padStart(2, '0')}:00`,
      closes: `${String(i).padStart(2, '0')}:30`,
    }));
    expect(refusal({ ...BASE, hours: many })).toEqual({
      message: 'Invalid location: at most 14 opening periods',
      field: 'hours',
    });
    expect(validateLocation({ ...BASE, hours: many.slice(0, MAX_HOURS_ENTRIES) }).ok).toBe(true);
  });
});
