import { test, expect } from '@playwright/test';
import { gotoReady, collectErrors } from './helpers.mjs';

test('首頁載入：console 無 error、無 pageerror', async ({ page }) => {
  const errors = collectErrors(page);
  await gotoReady(page);
  expect(errors).toEqual([]);
});

test('頁面有地圖 svg、時間軸 slider 與示意性近似字樣', async ({ page }) => {
  await gotoReady(page);
  await expect(page.locator('#map svg').first()).toBeAttached();
  await expect(page.getByRole('slider')).toBeVisible();
  await expect(page.getByText('示意性近似，非測繪邊界')).toBeAttached();
});

test('江山時序上游連結存在', async ({ page }) => {
  await gotoReady(page);
  const link = page.locator('a[href="https://github.com/DeanChensj/jiangshan-map"]');
  await expect(link).toBeAttached();
  await expect(link).toHaveText('改作自江山時序');
});
