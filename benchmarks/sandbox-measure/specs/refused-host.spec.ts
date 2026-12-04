import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://localhost:4200' });

test('stand-in: a host outside the allowed set answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
  await page.goto('http://localhost:4471/');
  await expect(page.locator('body')).toContainText('TFP-231 refused-host server');
});
