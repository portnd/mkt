import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import pg from 'pg';
import { E2E } from './env';

/** Signs in on the development Keycloak's own login page, as a person would. */
async function signIn(page: Page, path = '/', username = E2E.username): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(
    /localhost:58180\/realms\/agency-os\/protocol\/openid-connect\/auth/,
  );
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(E2E.password);
  await page.locator('#kc-login').click();
}

test('a team member signs in, manages a Brand Brain document and signs out', async ({
  page,
  context,
}) => {
  // Any Content-Security-Policy violation (a blocked script, style or form) fails the journey.
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });

  await signIn(page);

  // One tenant: the console goes straight to it.
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'แบรนด์', level: 1 })).toBeVisible();
  await expect(page.getByText('E2E tenant · เจ้าของเอเจนซี่')).toBeVisible();

  // The browser holds only an opaque, HttpOnly session cookie, and no token reaches the page.
  // Only the console's cookies: on localhost the browser also keeps Keycloak's (another port).
  const cookies = await context.cookies(`${E2E.consoleUrl}/auth/callback`);
  const session = cookies.find((cookie) => cookie.name === 'aos_session');
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Lax');
  expect(session?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(cookies.some((cookie) => cookie.value.startsWith('eyJ'))).toBe(false);
  expect(await page.content()).not.toContain('eyJ');

  // Security headers on every page.
  const response = await page.reload();
  const headers = response?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).toMatch(
    /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/,
  );
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('same-origin');
  expect(headers['x-powered-by']).toBeUndefined();

  // Create a brand.
  const brandName = `แบรนด์ทดสอบ ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await expect(page.getByRole('status')).toContainText(`สร้างแบรนด์ "${brandName}" แล้ว`);
  await page.getByRole('link', { name: brandName }).click();
  await expect(page.getByRole('heading', { name: brandName, level: 1 })).toBeVisible();

  // Six menus, and nothing the brand does not use (ADR 0056).
  const menu = page.getByRole('navigation', { name: 'เมนูของแบรนด์' });
  await expect(menu.getByRole('link')).toHaveText([
    'หน้าหลัก',
    'คอนเทนต์',
    'รีวิวและ Google',
    'ผลลัพธ์',
    'ข้อมูลแบรนด์',
    'ตั้งค่า',
  ]);
  await expect(menu.getByRole('link', { name: 'หน้าหลัก' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'วันนี้ไม่มีงานค้าง' })).toBeVisible();
  await menu.getByRole('link', { name: 'ข้อมูลแบรนด์' }).click();
  await expect(page.getByText('ยังไม่มีโปรไฟล์')).toBeVisible();
  await page.getByRole('link', { name: 'เอกสาร', exact: true }).click();

  // Validation errors appear on the field and keep what was typed.
  await page.getByLabel('เนื้อหา').fill('คอร์ส Sound Healing สำหรับองค์กร ราคา 15,000 บาทต่อครั้ง');
  await page.getByRole('button', { name: 'เพิ่มเอกสาร' }).click();
  await expect(page.getByText('กรุณากรอกชื่อเอกสาร')).toBeVisible();
  await expect(page.getByLabel('เนื้อหา')).toHaveValue(/ราคา 15,000 บาท/);

  // Add the document; without a worker in this test it stays waiting to be embedded.
  await page.getByLabel('ชื่อเอกสาร').fill('บริการสำหรับองค์กร');
  await page.getByRole('button', { name: 'เพิ่มเอกสาร' }).click();
  await expect(page.getByRole('status')).toContainText('เพิ่มเอกสาร "บริการสำหรับองค์กร" แล้ว');
  const item = page.getByRole('listitem').filter({ hasText: 'บริการสำหรับองค์กร' });
  await expect(item).toContainText('กำลังเตรียมให้ค้นหา');
  await expect(item).toContainText('เอกสารบริการ');

  // Erase it (PDPA): permanent, with a legal reason.
  await item.getByText('ลบ', { exact: true }).click();
  await expect(item).toContainText('กู้คืนไม่ได้');
  await item.getByLabel('เหตุผลในการลบ').selectOption('ingested_in_error');
  await item.getByRole('button', { name: 'ยืนยันการลบถาวร' }).click();
  await expect(page.getByText('ยังไม่มีเอกสาร')).toBeVisible();

  // A tool switched on joins the menu at once, and leaves it the same way.
  await menu.getByRole('link', { name: 'ตั้งค่า' }).click();
  const tools = page.getByRole('form', { name: 'เครื่องมือที่แบรนด์ใช้' });
  await tools.getByRole('checkbox', { name: /^การจอง/ }).check();
  await tools.getByRole('button', { name: 'บันทึก' }).click();
  await expect(menu.getByRole('link', { name: 'การจอง' })).toBeVisible();
  await tools.getByRole('checkbox', { name: /^การจอง/ }).uncheck();
  await tools.getByRole('button', { name: 'บันทึก' }).click();
  await expect(menu.getByRole('link', { name: 'การจอง' })).toHaveCount(0);
  await page.getByRole('link', { name: 'คิวอนุมัติ' }).click();
  await expect(page.getByRole('heading', { name: 'คิวอนุมัติ', level: 1 })).toBeVisible();

  // Sign out ends the console session and the single sign-on session.
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(`${E2E.consoleUrl}/auth/signed-out`);
  await expect(page.getByRole('heading', { name: 'ออกจากระบบแล้ว' })).toBeVisible();
  expect((await context.cookies()).some((cookie) => cookie.name === 'aos_session')).toBe(false);
  await page.goto('/');
  await expect(page.locator('#username')).toBeVisible();
  expect(violations).toEqual([]);
});

test('a team member connects Search Console to a brand, then pauses and resumes it', async ({
  page,
}) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  const brandName = `แบรนด์ข้อมูล ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await page.getByRole('link', { name: brandName }).click();
  await page.getByRole('link', { name: 'ตั้งค่า', exact: true }).click();
  await page.getByRole('link', { name: 'เชื่อมข้อมูล', exact: true }).click();
  await expect(page.getByText('ยังไม่ได้เชื่อมแหล่งข้อมูล')).toBeVisible();
  await expect(page.getByText('sync@agency-os-e2e.iam.gserviceaccount.com')).toHaveCount(2);

  // A wrong format is explained on the field, without a round trip to the API.
  await page.getByLabel('Property ของ Search Console').fill('example.com');
  await page.getByRole('button', { name: 'เชื่อม Search Console' }).click();
  await expect(
    page.getByText('ใช้รูปแบบ https://example.com/ หรือ sc-domain:example.com'),
  ).toBeVisible();

  const property = `sc-domain:e2e-${String(Date.now())}.example.com`;
  await page.getByLabel('Property ของ Search Console').fill(property);
  await page.getByRole('button', { name: 'เชื่อม Search Console' }).click();
  await expect(page.getByRole('status')).toContainText('เชื่อม Search Console แล้ว');
  const item = page.getByRole('listitem').filter({ hasText: property });
  await expect(item).toContainText('ดึงข้อมูลอยู่');
  await expect(item).toContainText('รอดึงข้อมูลครั้งแรก');

  await item.getByRole('button', { name: 'หยุดดึงข้อมูล' }).click();
  await expect(item).toContainText('หยุดไว้');
  await item.getByRole('button', { name: 'ดึงข้อมูลต่อ' }).click();
  await expect(item).toContainText('ดึงข้อมูลอยู่');

  // GA4: a Measurement ID (G-…) is the classic mistake; the form says what to use instead.
  await page.getByLabel('Property ID ของ GA4').fill('G-ABC123');
  await page.getByRole('button', { name: 'เชื่อม GA4' }).click();
  await expect(page.getByText(/ใช้ Property ID ที่เป็นตัวเลข/)).toBeVisible();
  const propertyId = String(Date.now()).slice(-9);
  await page.getByLabel('Property ID ของ GA4').fill(propertyId);
  await page.getByRole('button', { name: 'เชื่อม GA4' }).click();
  const ga4 = page.getByRole('listitem').filter({ hasText: `properties/${propertyId}` });
  await expect(ga4).toContainText('Google Analytics 4');
  await expect(ga4).toContainText('รอดึงข้อมูลครั้งแรก');

  // The report tab: nothing synced yet, so the week is flagged incomplete and nothing is anomalous.
  await page.getByRole('link', { name: 'ผลลัพธ์', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'เว็บและโฆษณา' })).toBeVisible();
  await expect(page.getByText('ข้อมูลสัปดาห์นี้ยังไม่ครบ', { exact: false })).toBeVisible();
  await expect(page.getByText('ยังไม่มีข้อมูล', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('rowheader', { name: 'คลิกจาก Google Search' })).toBeVisible();
  await expect(page.getByText('ไม่มีความผิดปกติที่รอรับทราบ')).toBeVisible();
  await page.getByRole('link', { name: '← สัปดาห์ก่อน' }).click();
  await expect(page).toHaveURL(/\/reports\?week=\d{4}-\d{2}-\d{2}$/);
});

test('returns to the page the user asked for, but never to another site', async ({ page }) => {
  await signIn(page, `/auth/login?returnTo=${encodeURIComponent('https://evil.example/')}`);
  await expect(page).toHaveURL(/localhost:53000\/t\/[0-9a-f-]{36}$/);

  const tenantPath = new URL(page.url()).pathname;
  await page.context().clearCookies();
  await signIn(page, `${tenantPath}/approvals`);
  await expect(page).toHaveURL(`${E2E.consoleUrl}${tenantPath}/approvals`);
});

test('refuses a callback that this browser did not start', async ({ page }) => {
  await page.goto('/auth/callback?code=forged&state=forged');
  await expect(page).toHaveURL(/\/auth\/error\?reason=expired$/);
  await expect(page.getByText('ขั้นตอนเข้าสู่ระบบหมดเวลาหรือถูกเปิดซ้ำ')).toBeVisible();
});

test('signs out only on POST', async ({ request }) => {
  const response = await request.get('/auth/logout', { maxRedirects: 0 });
  expect(response.status()).toBe(405);
});

test('shows the not-found page for a tenant the user does not belong to', async ({ page }) => {
  await signIn(page, '/t/01938f3e-0000-7000-8000-00000000dead');
  await expect(page.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toBeVisible();
});

/** The downloaded file's name and its text, byte-order mark included. */
async function downloaded(page: Page, start: () => Promise<void>): Promise<[string, string]> {
  const waiting: Promise<Download> = page.waitForEvent('download');
  await start();
  const download = await waiting;
  return [download.suggestedFilename(), await readFile(await download.path(), 'utf8')];
}

test('a client approver lands in the portal, reads the brand and downloads its reports', async ({
  page,
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });

  // The agency sets up the brand, and can preview the portal with its own permissions.
  await signIn(page);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  const tenantPath = new URL(page.url()).pathname;
  // The tenant's portal home, or its only brand there.
  const inPortal = (url: URL) =>
    url.pathname === `/portal${tenantPath}` ||
    url.pathname.startsWith(`/portal${tenantPath}/brands/`);
  const brandName = `แบรนด์ลูกค้า ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await expect(page.getByRole('status')).toContainText(`สร้างแบรนด์ "${brandName}" แล้ว`);
  await page.getByRole('link', { name: 'มุมมองลูกค้า', exact: true }).click();
  await expect(page).toHaveURL(inPortal);
  await expect(page.getByRole('note')).toContainText('ในฐานะเจ้าของเอเจนซี่');
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(`${E2E.consoleUrl}/auth/signed-out`);

  // The client signs in and lands in the portal, not the console.
  await signIn(page, '/', E2E.clientUsername);
  await expect(page).toHaveURL(inPortal);
  await expect(page.getByRole('note')).toHaveCount(0);
  await expect(page.getByText('พอร์ทัลลูกค้า · ผู้อนุมัติฝั่งลูกค้า')).toBeVisible();
  if (!page.url().includes('/brands/')) await page.getByRole('link', { name: brandName }).click();
  await expect(page.getByRole('heading', { name: brandName, level: 1 })).toBeVisible();

  // Home: nothing connected or booked yet, nothing waiting.
  await expect(page.getByRole('heading', { name: /^ตัวเลขสำคัญ/ })).toBeVisible();
  await expect(page.getByText('ยังไม่มีตัวเลขของสัปดาห์นี้', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ไม่มีงานรออนุมัติ' })).toBeVisible();
  await expect(page.getByText('ไม่มีความผิดปกติที่ต้องติดตาม')).toBeVisible();
  // Bookings and the pipeline stay out until the brand uses them (ADR 0056).
  await expect(page.getByText(/^การจอง/)).toHaveCount(0);
  await expect(page.getByText(/ไปป์ไลน์/)).toHaveCount(0);

  await page.getByRole('link', { name: 'รออนุมัติ', exact: true }).click();
  await expect(page.getByText('ไม่มีงานรออนุมัติ')).toBeVisible();

  await page.getByRole('link', { name: 'อนุมัติแล้ว', exact: true }).click();
  await expect(page.getByText('ยังไม่มีงานที่อนุมัติแล้ว')).toBeVisible();

  // Bookings are read-only for an approver: no confirm or cancel.
  await page.goto(new URL(page.url()).pathname.replace(/approved$/, 'bookings'));
  await expect(page.getByText('ไม่มีการจองใน 30 วันข้างหน้า')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ยกเลิกการจอง' })).toHaveCount(0);

  // Reports, and both downloads: UTF-8 with a byte-order mark for Excel, Thai headers.
  await page.getByRole('link', { name: 'รายงาน', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'รายงาน', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'เว็บและโฆษณา' })).toBeVisible();
  await expect(page.getByText('สัปดาห์นี้ไม่มีอะไรผิดปกติ')).toBeVisible();
  const [weeklyName, weekly] = await downloaded(page, () =>
    page.getByRole('link', { name: 'ดาวน์โหลดสรุปสัปดาห์' }).click(),
  );
  expect(weeklyName).toMatch(/^weekly-summary_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(weekly.startsWith('\uFEFF"ตัวชี้วัด","สกุลเงิน"')).toBe(true);
  const [dailyName, daily] = await downloaded(page, () =>
    page.getByRole('button', { name: 'ดาวน์โหลดตัวเลขรายวัน' }).click(),
  );
  expect(dailyName).toMatch(/^marketing-daily_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(daily.startsWith('\uFEFF"วันที่","คลิกจาก Google Search"')).toBe(true);

  // The agency's console sends a client back to the portal.
  await page.goto(tenantPath);
  await expect(page).toHaveURL(inPortal);

  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(`${E2E.consoleUrl}/auth/signed-out`);
  expect(violations).toEqual([]);
});

/**
 * An approved profile for a brand, as the word check needs before work is submitted. Claude drafts
 * profiles over MCP and a person approves them, so there is no form that writes one.
 */
async function approvedProfile(brandId: string): Promise<void> {
  const profile = {
    identity: { name: 'E2E', positioning: 'งานหลังคา' },
    voice: {
      traits: ['ตรงไปตรงมา'],
      formality: 'friendly',
      preferredTerms: [],
      avoidTerms: [],
      languages: ['th'],
    },
    offers: [],
    audiences: [],
    serviceAreas: [],
    guardrails: { prohibitedClaims: [], requiredDisclaimers: [] },
  };
  const client = new pg.Client({ connectionString: E2E.ownerDatabaseUrl });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO brand_brain.profiles
         (id, tenant_id, brand_id, version, status, profile, created_by_type, created_by_id,
          approved_by, approved_at)
       SELECT gen_random_uuid(), b.tenant_id, b.id, 1, 'approved', $2, 'system', 'e2e', u.id, now()
         FROM brand_brain.brands b, core.users u
        WHERE b.id = $1 AND u.idp_subject = $3`,
      [brandId, JSON.stringify(profile), E2E.userSubject],
    );
  } finally {
    await client.end();
  }
}

/** Plays the worker on a brand's order for ideas: Claude does this over MCP, outside the console. */
async function asWorker(
  brandId: string,
  work: (client: pg.Client) => Promise<void>,
): Promise<void> {
  const client = new pg.Client({ connectionString: E2E.ownerDatabaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await work(client);
    const { rowCount } = await client.query(
      `SELECT FROM content.production_jobs WHERE brand_id = $1 AND kind = 'ideas' AND attempts = 1`,
      [brandId],
    );
    expect(rowCount).toBe(1);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}

test('a person asks for ideas, watches the work and picks what to make', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  await signIn(page);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  const brandName = `แบรนด์ไอเดีย ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await page.getByRole('link', { name: brandName }).click();
  await page.getByRole('link', { name: 'สั่งผลิตชิ้นใหม่' }).click();
  await expect(page).toHaveURL(/\/content\/new$/);
  const brandId = /\/brands\/([0-9a-f-]{36})\//.exec(page.url())?.[1] ?? '';

  // Nothing to fill in or choose from a list: only a button.
  await expect(page.getByText('ยังไม่มีคอนเทนต์ให้เลือก')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByRole('button', { name: 'คิดคอนเทนต์ใหม่' }).click();
  await expect(page.getByRole('heading', { name: 'รอ Claude มารับงาน' })).toBeVisible();

  // The page follows the work by itself, without a reload.
  await asWorker(brandId, async (client) => {
    await client.query(
      `UPDATE content.production_jobs
          SET status = 'working', attempts = 1, claimed_by_type = 'user', claimed_by_id = 'e2e',
              claimed_at = now(), lease_expires_at = now() + interval '2 hours',
              note = 'ดูผลโพสต์เก่า',
              steps = jsonb_build_array(jsonb_build_object('at', now(), 'note', 'ดูผลโพสต์เก่า'))
        WHERE brand_id = $1`,
      [brandId],
    );
  });
  await expect(page.getByRole('heading', { name: 'Claude กำลังคิดคอนเทนต์ใหม่' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('list', { name: 'สิ่งที่ Claude ทำ' })).toContainText('ดูผลโพสต์เก่า');
  await asWorker(brandId, async (client) => {
    await client.query(
      `UPDATE content.production_jobs
          SET status = 'done', lease_expires_at = NULL, finished_at = now() WHERE brand_id = $1`,
      [brandId],
    );
    await client.query(
      `WITH batch AS (
         INSERT INTO content.idea_batches
           (id, tenant_id, brand_id, job_id, worked, not_worked, gaps,
            created_by_type, created_by_id, created_at)
         SELECT gen_random_uuid(), tenant_id, brand_id, id, ARRAY['คลิปก่อนและหลัง'], '{}',
                ARRAY['ยังไม่ได้เชื่อม Meta'], 'user', 'e2e', now()
           FROM content.production_jobs WHERE brand_id = $1
         RETURNING id, tenant_id, brand_id)
       INSERT INTO content.ideas
         (id, tenant_id, brand_id, batch_id, position, customer_group, audience,
          title, hook, reason, brief, sources)
       SELECT gen_random_uuid(), tenant_id, brand_id, id, n,
              CASE WHEN n <= 3 THEN 'เจ้าของบ้าน' ELSE 'โรงงาน' END, 'b2c',
              'ไอเดีย ' || n, 'หลังคารั่วตรงไหนก่อน', 'คนถามเรื่องนี้มากสุด', 'คลิปจากงานจริง',
              ARRAY['https://example.com/post']
         FROM batch, generate_series(1, 6) AS n`,
      [brandId],
    );
  });
  await expect(page.getByRole('group', { name: 'โรงงาน' })).toBeVisible({ timeout: 20_000 });
  await page.getByText('Claude ดูผลโพสต์เก่าแล้วเจออะไร').click();
  await expect(page.getByText('ยังไม่ได้เชื่อม Meta')).toBeVisible();

  // One order for pieces of several customer groups.
  await page.getByRole('checkbox', { name: 'ไอเดีย 1' }).check();
  await page.getByRole('checkbox', { name: 'ไอเดีย 5' }).check();
  await expect(page.getByText('เลือกแล้ว 2 ชิ้น')).toBeVisible();
  await page.getByRole('button', { name: 'ให้ Claude ทำ' }).click();
  await expect(page).toHaveURL(/\/content\?stage=making$/);
  // No computer with Claude is on in this run, so the two orders wait for one.
  await expect(page.getByRole('region', { name: 'งานของ Claude' })).toContainText(
    'รอ 2 งาน · เครื่องที่มี Claude ยังไม่ได้เปิด',
  );
  await page.goto(page.url().replace(/\?.*$/, '/new'));
  await expect(page.getByText('เหลือให้เลือก 4 ชิ้น')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  // The order button takes the menu's place, so nothing covers it.
  await page.getByRole('checkbox', { name: 'ไอเดีย 2' }).check();
  await page.getByRole('button', { name: 'ให้ Claude ทำ' }).click({ trial: true });
  await expect(page.locator('.dock')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });

  // A piece can be taken back, and ordered again.
  await page.getByRole('link', { name: 'สั่งแล้ว ดูชิ้นนี้' }).first().click();
  // The piece carries the idea's brief, kept folded under the work.
  await page.getByText('บรีฟและลิงก์ติดตาม').click();
  await expect(
    page.getByRole('definition').filter({ hasText: 'กลุ่มลูกค้า: เจ้าของบ้าน' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'ยกเลิก' }).click();
  await page.getByRole('button', { name: 'ให้ Claude ทำ' }).click();
  await expect(page.getByRole('heading', { name: 'รอ Claude มารับงาน' })).toBeVisible();
  expect(violations).toEqual([]);
});

/** A vertical MP4 of `megabytes`: a real header, then padding. Only its size and header matter. */
function clip(megabytes: number): Buffer {
  const u32 = (value: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(value);
    return bytes;
  };
  const box = (type: string, ...content: Buffer[]) => {
    const body = Buffer.concat(content);
    return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]);
  };
  const matrix = Buffer.alloc(36);
  matrix.writeInt32BE(65_536, 0);
  return Buffer.concat([
    box('ftyp', Buffer.from('isom'), u32(0)),
    box(
      'moov',
      box('mvhd', u32(0), u32(0), u32(0), u32(1_000), u32(15_000)),
      box('trak', box('tkhd', Buffer.alloc(40), matrix, u32(1080 * 65_536), u32(1920 * 65_536))),
    ),
    // Different every run: the library keeps the same bytes only once per brand.
    box('free', Buffer.from(String(Date.now())), Buffer.alloc(megabytes * 1024 * 1024)),
  ]);
}

test('a post goes from files to the team, the client and the ready files', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });

  await signIn(page);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  const brandName = `แบรนด์สื่อ ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await page.getByRole('link', { name: brandName }).click();
  await expect(page.getByRole('heading', { name: brandName, level: 1 })).toBeVisible();
  const brand = new URL(page.url()).pathname;
  const write = async (format: string, channel: string, title: string) => {
    await page.goto(`${brand}/content/write`);
    const form = page.getByRole('form', { name: 'สร้างคอนเทนต์' });
    await form.getByLabel('รูปแบบ').selectOption(format);
    await form.getByLabel('ช่องทาง').selectOption(channel);
    await form.getByLabel('หัวข้อ').fill(title);
    await form.getByLabel('เนื้อหา (Markdown)').fill('ดูงานจริงก่อนตัดสินใจ');
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page).toHaveURL(/\/content\/[0-9a-f-]{36}$/);
  };

  await write('story', 'facebook', 'สตอรี่หน้าฝน');
  // The post says what the system will do with it, and the brand's Page is not connected yet.
  await expect(page.getByText('โพสต์อัตโนมัติได้เฉพาะรูปแบบแคปชั่น')).toBeVisible();
  await page.goto(`${brand}/content/channels`);
  await expect(page.getByText('ยังไม่ได้เชื่อมเพจ')).toBeVisible();
  // Refused before anything is sent to Facebook.
  await page.getByLabel('โทเค็นของเพจ').fill('cut-short');
  await page.getByRole('button', { name: 'เชื่อมเพจ' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'โทเค็นไม่ครบ' })).toBeVisible();
  await write('media_set', 'multi', 'หลังคาใหม่ก่อนหน้าฝน');
  const post = new URL(page.url()).pathname;

  // A real JPEG, shown back from the library: the browser decodes it, so the bytes are intact.
  const picker = page.getByLabel('เพิ่มรูปหรือวิดีโอ');
  const upload = page.getByRole('button', { name: 'อัปโหลด' });
  const photo = await page.screenshot({ type: 'jpeg' });
  await picker.setInputFiles({ name: 'roof.jpg', mimeType: 'image/jpeg', buffer: photo });
  await upload.click();
  await expect(page.getByRole('status')).toContainText('บันทึกสื่อของโพสต์แล้ว');
  const files = page.getByRole('list', { name: 'สื่อของโพสต์' });
  const viewer = page.getByRole('region', { name: 'ไฟล์ในชุดนี้' });
  const picture = viewer.getByRole('img').first();
  await expect(files.getByRole('img')).toHaveCount(1);
  const decodedWidth = () =>
    picture.evaluate((image) => (image instanceof HTMLImageElement ? image.naturalWidth : 0));
  await expect.poll(decodedWidth).toBeGreaterThan(0);

  // Larger than the 10 MB a Next.js proxy would pass on: the upload must not be cut off.
  const video = clip(12);
  await page.getByLabel('ไฟล์นี้เป็น').selectOption('ai_generated');
  await picker.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: video });
  await upload.click();
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await expect(files).toContainText('1080×1920 · 0:15 นาที');
  await expect(files).toContainText('สร้างด้วย AI');
  const source = (await files.locator('video').getAttribute('src')) ?? '';
  const part = await page.request.get(source, { headers: { range: 'bytes=0-99' } });
  expect(part.status()).toBe(206);
  expect(part.headers()['content-range']).toBe(`bytes 0-99/${String(video.length)}`);

  // Not a picture, whatever its name says.
  const fake = Buffer.from('<script>alert(1)</script>');
  await picker.setInputFiles({ name: 'fake.jpg', mimeType: 'image/jpeg', buffer: fake });
  await upload.click();
  await expect(page.getByRole('alert').filter({ hasText: 'ใช้ไฟล์นี้ไม่ได้' })).toBeVisible();
  // A form on another site cannot upload with this browser's session.
  const folder = source.split('/').slice(0, -1).join('/');
  const foreign = await page.request.post(`${folder}?origin=real`, {
    headers: { origin: 'https://evil.example' },
    data: photo,
  });
  expect(foreign.status()).toBe(403);

  // A strip of many pictures scrolls by itself: a phone's page stays as wide as the phone.
  const shots: { name: string; mimeType: string; buffer: Buffer }[] = [];
  for (const height of [500, 510, 520, 530, 540, 550]) {
    const clipped = { x: 0, y: 0, width: 400, height };
    shots.push({
      name: `shot-${String(height)}.jpg`,
      mimeType: 'image/jpeg',
      buffer: await page.screenshot({ type: 'jpeg', clip: clipped }),
    });
  }
  await picker.setInputFiles(shots);
  await upload.click();
  await expect(files.getByRole('listitem')).toHaveCount(8);
  await page.setViewportSize({ width: 390, height: 844 });
  await viewer.getByRole('button', { name: 'ภาพฟีด' }).first().click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });

  // Order and removal save at once.
  await files.getByRole('button', { name: 'เลื่อนขึ้นก่อน' }).first().click();
  await expect(files.getByRole('listitem').first().locator('video')).toHaveCount(1);

  // A person's own look at the files: sent back only with a reason, then passed.
  await expect(page.getByText('ไม่มีผลตรวจ', { exact: true })).toBeVisible();
  const look = page.getByRole('form', { name: 'ตรวจคุณภาพสื่อ' });
  await look.getByRole('button', { name: 'ให้แก้ก่อน' }).click();
  await expect(look.getByText('กรุณาบอกว่าต้องแก้ไขอะไร')).toBeVisible();
  await look.getByRole('button', { name: 'คุณภาพผ่าน' }).click();
  await expect(page.getByText('ผ่านแล้ว', { exact: true })).toBeVisible();

  const [, tenantId = '', brandId = '', itemId = ''] =
    /\/t\/([^/]+)\/brands\/([^/]+)\/content\/([^/]+)$/.exec(page.url()) ?? [];
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(`${E2E.consoleUrl}/auth/signed-out`);
  expect((await page.request.get(source)).status()).toBe(401);

  // The client cannot see work the team has not passed on, not even by its address.
  const portal = `/portal/t/${tenantId}/brands/${brandId}`;
  await signIn(page, '/', E2E.clientUsername);
  await expect(page).toHaveURL(/\/portal\//);
  await page.goto(`${portal}/approvals/content/${itemId}`);
  await expect(page.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toBeVisible();
  await page.goto(portal);
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();

  // The team submits (the brand needs an approved profile first), looks and passes it on.
  await signIn(page, post);
  await page.getByRole('button', { name: 'ส่งตรวจ', exact: true }).click();
  await expect(page.getByText(/ยังไม่มีโปรไฟล์ที่อนุมัติ/)).toBeVisible();
  await approvedProfile(brandId);
  await page.getByRole('button', { name: 'ส่งตรวจ', exact: true }).click();
  await page.getByRole('button', { name: 'ผ่าน ส่งให้ลูกค้า' }).click();
  // Deciding goes on: with no other piece waiting for the team, the list, saying so.
  await expect(page.getByText('ส่งให้ลูกค้าแล้ว ไม่มีชิ้นอื่นรอตรวจแล้ว')).toBeVisible();
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();

  // The client finds it waiting, looks at each file and approves; nothing can be changed there.
  await signIn(page, portal, E2E.clientUsername);
  await expect(page.getByRole('heading', { name: 'มี 1 ชิ้นรอคุณดู' })).toBeVisible();
  await page.getByRole('link', { name: /หลังคาใหม่ก่อนหน้าฝน/ }).click();
  await expect(viewer.locator('video')).toHaveCount(1);
  await viewer
    .getByRole('button', { name: /^สตอรี่|^ภาพฟีด/ })
    .first()
    .click();
  await expect.poll(decodedWidth).toBeGreaterThan(0);
  await expect(page.getByLabel('เพิ่มรูปหรือวิดีโอ')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'ดาวน์โหลดทั้งชุด' })).toHaveCount(0);
  await page.getByRole('button', { name: 'อนุมัติทั้งชุด' }).click();
  // Approving goes on too: nothing else waits, so the list says so (the files are in "อนุมัติแล้ว").
  await expect(page.getByText('อนุมัติแล้ว ไม่มีชิ้นอื่นรออนุมัติแล้ว')).toBeVisible();
  await page.getByRole('link', { name: 'อนุมัติแล้ว', exact: true }).first().click();
  await expect(page.getByRole('list', { name: 'ไฟล์พร้อมใช้' })).toContainText('หลังคาใหม่ก่อนหน้าฝน');
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();

  // The team takes the approved files away as one ZIP.
  await signIn(page, `/t/${tenantId}/brands/${brandId}/content/files`);
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'ดาวน์โหลดทั้งชุด' }).click();
  const zip = await waiting;
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  const bytes = await readFile(await zip.path());
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  expect(bytes.length).toBeGreaterThan(video.length);
  expect(violations).toEqual([]);
});

test("a brand's report is about the channels chosen in its settings", async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  const brandName = `แบรนด์ไอจี ${String(Date.now())}`;
  await page.getByLabel('ชื่อแบรนด์').fill(brandName);
  await page.getByRole('button', { name: 'สร้างแบรนด์' }).click();
  await page.getByRole('link', { name: brandName }).click();
  await expect(page).toHaveURL(/\/brands\/[0-9a-f-]{36}/);
  const brand = /^.*\/brands\/[0-9a-f-]{36}/.exec(page.url())?.[0] ?? '';

  await page.goto(`${brand}/reports`);
  for (const name of ['เว็บและโฆษณา', 'Instagram', 'Facebook']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }

  await page.goto(`${brand}/settings`);
  const chooser = page.getByRole('form', { name: 'ช่องทางในรายงาน' });
  await chooser.getByRole('checkbox', { name: /^เว็บ/ }).uncheck();
  await chooser.getByRole('checkbox', { name: /^Facebook/ }).uncheck();
  await chooser.getByRole('button', { name: 'บันทึก' }).click();
  await expect(chooser.getByRole('status')).toBeVisible();

  await page.goto(`${brand}/reports`);
  await expect(page.getByRole('heading', { name: 'Instagram', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Facebook', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'เว็บและโฆษณา' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'เชื่อม Instagram' })).toBeVisible();
});
