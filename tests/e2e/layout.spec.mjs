import { test, expect } from '@playwright/test';
import { gotoReady } from './helpers.mjs';

test('主要區塊在 viewport 內、不重疊、無水平捲軸', async ({ page }) => {
  await gotoReady(page);
  const vp = page.viewportSize();
  const rect = (sel) => page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height };
  });
  const top = await rect('.topbar');
  const map = await rect('#map');
  const tl = await rect('#timeline');
  for (const [name, r] of [['topbar', top], ['map', map], ['timeline', tl]]) {
    expect(r.h, `${name} 高度`).toBeGreaterThan(0);
    expect(r.left, `${name} left`).toBeGreaterThanOrEqual(-0.5);
    expect(r.right, `${name} right`).toBeLessThanOrEqual(vp.width + 0.5);
    expect(r.top, `${name} top`).toBeGreaterThanOrEqual(-0.5);
    expect(r.bottom, `${name} bottom`).toBeLessThanOrEqual(vp.height + 0.5);
  }
  expect(top.bottom).toBeLessThanOrEqual(map.top + 1);
  expect(map.bottom).toBeLessThanOrEqual(tl.top + 1);

  const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(noHScroll).toBe(true);
  await expect(page.getByRole('slider')).toBeInViewport();
});
