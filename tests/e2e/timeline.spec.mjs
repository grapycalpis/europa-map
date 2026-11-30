import { test, expect } from '@playwright/test';
import { gotoReady } from './helpers.mjs';

const val = (s) => expect(s);

test.describe('時間軸鍵盤', () => {
  test('方向鍵 1 年、Shift 10 年', async ({ page }) => {
    const s = await gotoReady(page, '?year=1815');
    await s.focus();
    await s.press('ArrowRight');
    await val(s).toHaveAttribute('aria-valuenow', '1816');
    await s.press('ArrowLeft');
    await s.press('ArrowLeft');
    await val(s).toHaveAttribute('aria-valuenow', '1814');
    await s.press('Shift+ArrowRight');
    await val(s).toHaveAttribute('aria-valuenow', '1824');
    await s.press('Shift+ArrowLeft');
    await val(s).toHaveAttribute('aria-valuenow', '1814');
  });

  test('Home 到 -509、End 到 2026', async ({ page }) => {
    const s = await gotoReady(page, '?year=1815');
    await s.focus();
    await s.press('Home');
    await val(s).toHaveAttribute('aria-valuenow', '-509');
    await s.press('End');
    await val(s).toHaveAttribute('aria-valuenow', '2026');
  });

  test('1 年按 ← 到 -1，沒有 0 年，並顯示西元前1年', async ({ page }) => {
    const s = await gotoReady(page, '?year=1');
    await s.focus();
    await s.press('ArrowLeft');
    await val(s).toHaveAttribute('aria-valuenow', '-1');
    await val(s).toHaveAttribute('aria-valuetext', /西元前1年/);
    await expect(page.locator('.tl-year')).toHaveText('西元前1年');
    await s.press('ArrowRight');
    await val(s).toHaveAttribute('aria-valuenow', '1');
  });

  test('Shift+← 從 5 年跨過 0 年', async ({ page }) => {
    const s = await gotoReady(page, '?year=5');
    await s.focus();
    await s.press('Shift+ArrowLeft'); // 5 → -6（略過 0）
    await val(s).toHaveAttribute('aria-valuenow', '-6');
  });
});
