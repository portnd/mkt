import { expect, test, type Page } from '@playwright/test';
import { E2E } from './env';

/** Signs in on the development Keycloak's own login page, as a person would. */
async function signIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(
    /localhost:58180\/realms\/agency-os\/protocol\/openid-connect\/auth/,
  );
  await page.locator('#username').fill(E2E.username);
  await page.locator('#password').fill(E2E.password);
  await page.locator('#kc-login').click();
}

test('a platform operator creates a workspace and the invitee accepts the one-time link', async ({
  page,
  browser,
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });

  // The e2e owner is a platform operator (prepare.ts).
  await signIn(page, '/admin');
  await expect(page.getByRole('heading', { name: 'ผู้ดูแลแพลตฟอร์ม', level: 1 })).toBeVisible();

  const stamp = String(Date.now());
  const slug = `e2e-client-${stamp}`;
  const email = `invitee-${stamp}@agency-os.test`;
  await page.getByLabel('ชื่อ workspace (ชื่อลูกค้า)').fill(`E2E Client ${stamp}`);
  await page.getByLabel('Slug').fill(slug);
  await page.getByLabel('งบ AI/API ต่อเดือน (USD)').fill('5');
  // Do not join: the owner keeps exactly one tenant for the other journeys.
  await page.getByLabel('ให้ฉันเป็นเจ้าของเอเจนซี่ใน workspace นี้').uncheck();
  await page.getByLabel('อีเมลผู้ได้รับเชิญคนแรก (ไม่บังคับ)').fill(email);
  await page.getByLabel('บทบาทของผู้ได้รับเชิญ').selectOption('client_admin');
  await page.getByRole('button', { name: 'สร้าง workspace' }).click();

  const linkField = page.getByLabel('ลิงก์เชิญ');
  await expect(linkField).toBeVisible();
  const link = await linkField.inputValue();
  expect(link).toMatch(new RegExp(`^${E2E.consoleUrl}/invite#[A-Za-z0-9_-]{43}$`));
  await expect(page.getByText(slug)).toBeVisible();

  // The invitee opens the link in their own browser, signed in to nothing.
  const inviteeContext = await browser.newContext();
  const invitee = await inviteeContext.newPage();
  const requests: string[] = [];
  invitee.on('request', (request) => requests.push(request.url()));
  await invitee.goto(link);
  await expect(
    invitee.getByRole('heading', { name: `คำเชิญเข้าร่วม E2E Client ${stamp}` }),
  ).toBeVisible();
  // The secret is gone from the address bar, and no request ever carried it.
  await expect(invitee).toHaveURL(`${E2E.consoleUrl}/invite`);
  const token = link.split('#')[1] ?? '';
  expect(requests.some((url) => url.includes(token))).toBe(false);

  // A username of their own, and the name the team sees (ADR 0071).
  const username = `e2e-${stamp}`.toLowerCase();
  await invitee.getByLabel('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ').fill(username);
  await invitee.getByLabel('ชื่อของคุณ').fill('E2E Invitee');
  await invitee.getByRole('button', { name: 'ยอมรับคำเชิญ' }).click();
  await expect(invitee.getByText('เข้าร่วมเรียบร้อยแล้ว')).toBeVisible();
  await expect(invitee.getByText(username, { exact: true })).toBeVisible();
  await expect(invitee.getByText('รหัสผ่านชั่วคราว (แสดงครั้งเดียว):')).toBeVisible();

  // The link works once. A fresh page: on /invite, going to /invite#… is only a fragment change.
  const again = await inviteeContext.newPage();
  await again.goto(link);
  await expect(again.getByText('ลิงก์เชิญนี้ถูกใช้ไปแล้ว')).toBeVisible();
  await inviteeContext.close();

  expect(violations).toEqual([]);
});
