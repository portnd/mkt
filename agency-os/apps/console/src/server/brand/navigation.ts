import type { Brand, Permission } from '../api/client';

/**
 * A brand's menus (ADR 0056): six named after the work, each with the pages that answer it, plus
 * the tools the brand switched on. Built from the permissions the API reports, so a menu never
 * leads to a page the API would refuse; the API still checks every call.
 */

export type BrandTool = Brand['tools'][number];

export interface MenuPage {
  readonly href: string;
  readonly label: string;
  /** Marked only at its own address: what opens from it may belong to another page. */
  readonly exact?: boolean;
}

export interface Menu {
  readonly id: string;
  readonly label: string;
  /** Where the menu opens: its first page the member may see. */
  readonly href: string;
  readonly pages: readonly MenuPage[];
  /** Pages that belong to this menu without being listed in it. */
  readonly alsoUnder: readonly string[];
}

interface PageSpec {
  readonly path: string;
  readonly label: string;
  readonly needs: Permission;
  readonly exact?: boolean;
}

interface MenuSpec {
  readonly id: string;
  readonly label: string;
  readonly tool?: BrandTool;
  /** Any one of these lets the member see the menu at all. */
  readonly onlyFor?: readonly Permission[];
  readonly pages: readonly PageSpec[];
  readonly alsoUnder?: readonly string[];
}

const MENUS: readonly MenuSpec[] = [
  { id: 'home', label: 'หน้าหลัก', pages: [{ path: '', label: 'หน้าหลัก', needs: 'brand.read' }] },
  {
    id: 'content',
    label: 'คอนเทนต์',
    pages: [
      // A piece under /content/… is work in progress or a ready file; its status tells, not its path.
      { path: '/content', label: 'งานที่ทำอยู่', needs: 'content.read', exact: true },
      { path: '/content/files', label: 'ไฟล์พร้อมใช้', needs: 'content.read' },
      { path: '/content/calendar', label: 'ปฏิทิน', needs: 'content.read' },
      { path: '/content/channels', label: 'โพสต์อัตโนมัติ', needs: 'content.read' },
      { path: '/inspiration', label: 'แรงบันดาลใจ', needs: 'growth.read' },
    ],
  },
  {
    id: 'reviews',
    label: 'รีวิวและ Google',
    pages: [{ path: '/local', label: 'รีวิวและ Google', needs: 'local_search.read' }],
  },
  {
    id: 'results',
    label: 'ผลลัพธ์',
    pages: [
      { path: '/reports', label: 'รายงาน', needs: 'analytics.read' },
      { path: '/growth', label: 'อะไรได้ผล', needs: 'growth.read' },
      { path: '/seo', label: 'คำค้นบน Google', needs: 'analytics.read' },
    ],
  },
  {
    id: 'booking',
    label: 'การจอง',
    tool: 'booking',
    pages: [{ path: '/booking', label: 'การจอง', needs: 'booking.read' }],
  },
  {
    id: 'pipeline',
    label: 'ลูกค้าองค์กร',
    tool: 'pipeline',
    pages: [{ path: '/pipeline', label: 'ลูกค้าองค์กร', needs: 'pipeline.read' }],
  },
  {
    id: 'ads',
    label: 'โฆษณา',
    tool: 'ads',
    pages: [{ path: '/media', label: 'โฆษณา', needs: 'media.read' }],
  },
  {
    id: 'brand',
    label: 'ข้อมูลแบรนด์',
    pages: [
      { path: '/profiles', label: 'โปรไฟล์แบรนด์', needs: 'brand.read' },
      { path: '/audience', label: 'กลุ่มลูกค้า', needs: 'insight.read' },
      { path: '/documents', label: 'เอกสาร', needs: 'brand.read' },
      { path: '/search', label: 'ค้นหา', needs: 'brand.read' },
      { path: '/research', label: 'วิจัยตลาด', needs: 'research.read' },
    ],
  },
  {
    id: 'settings',
    label: 'ตั้งค่า',
    onlyFor: ['brand.profile.approve', 'analytics.manage'],
    pages: [
      { path: '/settings', label: 'ตั้งค่าแบรนด์', needs: 'brand.read' },
      { path: '/data', label: 'เชื่อมข้อมูล', needs: 'analytics.read' },
    ],
    alsoUnder: ['/readiness', '/feedback', '/launch', '/booking', '/pipeline', '/media'],
  },
];

export function brandMenus(
  base: string,
  tools: readonly BrandTool[],
  permissions: readonly Permission[],
): Menu[] {
  const has = (permission: Permission) => permissions.includes(permission);
  return MENUS.flatMap((menu) => {
    if (menu.tool !== undefined && !tools.includes(menu.tool)) return [];
    if (menu.onlyFor !== undefined && !menu.onlyFor.some(has)) return [];
    const pages = menu.pages
      .filter((page) => has(page.needs))
      .map(({ path, label, exact }) => ({
        href: `${base}${path}`,
        label,
        ...(exact === true && { exact }),
      }));
    const [first] = pages;
    if (first === undefined) return [];
    return [
      {
        id: menu.id,
        label: menu.label,
        href: first.href,
        pages,
        alsoUnder: (menu.alsoUnder ?? []).map((path) => `${base}${path}`),
      },
    ];
  });
}

const under = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** The address among these that a path sits under; `exact` only ever matches itself. */
export function currentHref(
  hrefs: readonly string[],
  exact: string,
  pathname: string,
): string | undefined {
  return hrefs
    .filter((href) => (href === exact ? pathname === href : under(pathname, href)))
    .sort((a, b) => b.length - a.length)[0];
}

/** The menu and page a path belongs to: the longest address it sits under, the home page last. */
export function currentPlace(
  menus: readonly Menu[],
  pathname: string,
): { readonly menu: Menu; readonly page: MenuPage | undefined } | undefined {
  let best: { menu: Menu; page: MenuPage | undefined; length: number } | undefined;
  const consider = (menu: Menu, page: MenuPage | undefined, href: string, matches: boolean) => {
    if (matches && href.length > (best?.length ?? -1)) best = { menu, page, length: href.length };
  };
  for (const menu of menus) {
    for (const page of menu.pages) {
      const matches = menu.id === 'home' ? pathname === page.href : under(pathname, page.href);
      const marked = page.exact === true && pathname !== page.href ? undefined : page;
      consider(menu, marked, page.href, matches);
    }
    for (const href of menu.alsoUnder) consider(menu, undefined, href, under(pathname, href));
  }
  return best === undefined ? undefined : { menu: best.menu, page: best.page };
}

/** Pages few people open, linked from the settings page instead of the menus. */
export function otherPages(
  base: string,
  tools: readonly BrandTool[],
  permissions: readonly Permission[],
): MenuPage[] {
  const specs: readonly (PageSpec & { readonly tool?: BrandTool })[] = [
    { path: '/readiness', label: 'ความพร้อมของข้อมูล', needs: 'brand.read' },
    { path: '/feedback', label: 'คำถามที่แบรนด์ยังไม่มีคำตอบ', needs: 'feedback.read' },
    { path: '/launch', label: 'เปิดตัวเว็บไซต์', needs: 'web.launch.read' },
    { path: '/booking', label: 'การจอง', needs: 'booking.read', tool: 'booking' },
    { path: '/pipeline', label: 'ลูกค้าองค์กร', needs: 'pipeline.read', tool: 'pipeline' },
    { path: '/media', label: 'โฆษณา', needs: 'media.read', tool: 'ads' },
  ];
  return specs
    .filter((page) => permissions.includes(page.needs))
    .filter((page) => page.tool === undefined || !tools.includes(page.tool))
    .map(({ path, label }) => ({ href: `${base}${path}`, label }));
}
