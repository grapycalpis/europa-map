// 共用輔助：等待應用程式啟動完成（is-ready 與 window.europa 都就緒）
import { expect } from '@playwright/test';

export async function gotoReady(page, search = '') {
  await page.goto(search);
  await expect(page.locator('html.is-ready')).toBeAttached();
  await page.waitForFunction(() => !!window.europa);
  return page.getByRole('slider');
}

export const yearOf = (slider) => slider.getAttribute('aria-valuenow').then(Number);

/** 收集 console error 與 pageerror（含資源載入失敗） */
export function collectErrors(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}
