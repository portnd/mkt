import { describe, expect, it } from 'vitest';
import type { Permission } from '../api/client';
import { brandMenus, currentPlace, otherPages } from './navigation';

const BASE = '/t/a/brands/b';
const ALL: readonly Permission[] = [
  'brand.read',
  'brand.profile.approve',
  'analytics.read',
  'content.read',
  'local_search.read',
  'growth.read',
  'insight.read',
  'research.read',
  'booking.read',
  'pipeline.read',
  'media.read',
  'feedback.read',
  'web.launch.read',
];
const ids = (menus: ReturnType<typeof brandMenus>) => menus.map((menu) => menu.id);

describe('brandMenus', () => {
  it('shows the six menus to someone who runs the brand, whatever else they may read', () => {
    expect(brandMenus(BASE, [], ALL).map((menu) => menu.label)).toEqual([
      'หน้าหลัก',
      'คอนเทนต์',
      'รีวิวและ Google',
      'ผลลัพธ์',
      'ข้อมูลแบรนด์',
      'ตั้งค่า',
    ]);
  });

  it('adds a tool only when the brand uses it and the member may read it', () => {
    expect(ids(brandMenus(BASE, ['booking', 'ads'], ALL))).toEqual([
      'home',
      'content',
      'reviews',
      'results',
      'booking',
      'ads',
      'brand',
      'settings',
    ]);
    expect(ids(brandMenus(BASE, ['booking'], ['brand.read']))).toEqual(['home', 'brand']);
  });

  it('opens a menu at the first page the member may see', () => {
    const results = brandMenus(BASE, [], ['growth.read']);
    expect(results).toEqual([
      // The inspiration board needs only growth.read, so the content menu opens on it (ADR 0076).
      {
        id: 'content',
        label: 'คอนเทนต์',
        href: `${BASE}/inspiration`,
        pages: [{ href: `${BASE}/inspiration`, label: 'แรงบันดาลใจ' }],
        alsoUnder: [],
      },
      {
        id: 'results',
        label: 'ผลลัพธ์',
        href: `${BASE}/growth`,
        pages: [{ href: `${BASE}/growth`, label: 'อะไรได้ผล' }],
        alsoUnder: [],
      },
    ]);
  });
});

describe('currentPlace', () => {
  const menus = brandMenus(BASE, ['booking'], ALL);
  const at = (path: string) => {
    const place = currentPlace(menus, `${BASE}${path}`);
    return [place?.menu.id, place?.page?.label];
  };

  it.each([
    ['', 'home', 'หน้าหลัก'],
    ['/content', 'content', 'งานที่ทำอยู่'],
    ['/content/files', 'content', 'ไฟล์พร้อมใช้'],
    ['/content/0193', 'content', undefined],
    ['/profiles/3', 'brand', 'โปรไฟล์แบรนด์'],
    ['/booking/new', 'settings', undefined],
    ['/readiness', 'settings', undefined],
    ['/media/proposals/1', 'settings', undefined],
    ['/unknown', undefined, undefined],
  ])('finds %j', (path, menu, page) => {
    // Booking is switched on here, so its own menu wins over the settings it would sit under.
    expect(at(path)).toEqual(path === '/booking/new' ? ['booking', 'การจอง'] : [menu, page]);
  });

  it('does not take a longer name for the same page', () => {
    expect(at('/content-old')).toEqual([undefined, undefined]);
  });
});

describe('otherPages', () => {
  it('lists the pages outside the menus, without the tools that are switched on', () => {
    expect(otherPages(BASE, ['booking'], ALL).map((page) => page.href)).toEqual([
      `${BASE}/readiness`,
      `${BASE}/feedback`,
      `${BASE}/launch`,
      `${BASE}/pipeline`,
      `${BASE}/media`,
    ]);
    expect(otherPages(BASE, [], [])).toEqual([]);
  });
});
