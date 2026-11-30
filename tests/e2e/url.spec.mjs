import { test, expect } from '@playwright/test';
import { gotoReady, collectErrors } from './helpers.mjs';

test('?year=-216&lang=en：顯示 216 BCE，html lang 為英文', async ({ page }) => {
  await gotoReady(page, '?year=-216&lang=en');
  await expect(page.locator('.tl-year')).toHaveText('216 BCE');
  await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
});

test('?year=0 修正為 1', async ({ page }) => {
  const s = await gotoReady(page, '?year=0');
  await expect(s).toHaveAttribute('aria-valuenow', '1');
});

test('?year=前509 解析為 -509', async ({ page }) => {
  const s = await gotoReady(page, `?year=${encodeURIComponent('前509')}`);
  await expect(s).toHaveAttribute('aria-valuenow', '-509');
});

test('使用者互動前不改寫網址', async ({ page }) => {
  const s = await gotoReady(page, '?year=0');
  const before = page.url();
  // 負向斷言只能等待：在頁面內等超過 router 的 400ms 防抖
  await page.evaluate(() => new Promise((r) => setTimeout(r, 900)));
  expect(page.url()).toBe(before);
  await expect(s).toHaveAttribute('aria-valuenow', '1');
});

test('拖動時間軸後 replaceState 寫入 year，history.length 不增加', async ({ page }) => {
  const s = await gotoReady(page, '?year=1815');
  const len = await page.evaluate(() => history.length);
  const box = await s.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, y, { steps: 5 });
  await page.mouse.up();
  const now = Number(await s.getAttribute('aria-valuenow'));
  expect(now).not.toBe(1815);
  await expect.poll(() => new URL(page.url()).searchParams.get('year')).toBe(String(now));
  expect(await page.evaluate(() => history.length)).toBe(len);
});

test('非法參數不造成錯誤', async ({ page }) => {
  const errors = collectErrors(page);
  const s = await gotoReady(page, '?zoom=abc&year=xyz&center=foo&layers=%%&event=nonexistent');
  await expect(s).toBeVisible();
  expect(errors).toEqual([]);
});
