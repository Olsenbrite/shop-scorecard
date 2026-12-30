import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Serves dist/ under a sub-path, as GitHub Pages does, and records anything else the page asks for.
const SITE = 'http://pages.test/shop-scorecard/';
const results = JSON.parse(readFileSync('dist/scorecard.json', 'utf8'));
let otherRequests;

test.beforeEach(async ({ page }) => {
  otherRequests = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === SITE) return route.fulfill({ path: 'dist/index.html' });
    if (url === `${SITE}scorecard.json`) return route.fulfill({ path: 'dist/scorecard.json' });
    if (!url.startsWith('data:')) otherRequests.push(url);
    return route.abort();
  });
  await page.goto(SITE);
});

test('the page names the lowest shop, does not score the unranked one, and asks no other site', async ({ page }) => {
  const thisWeek = results.scorecard.filter((s) => s.week_start === results.latestWeek);
  const lowest = thisWeek.filter((s) => s.score !== null).sort((a, b) => a.score - b.score)[0];
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${lowest.shop} needs help first`);

  const rows = page.locator('.shop');
  await expect(rows).toHaveCount(8);
  for (const { shop } of thisWeek.filter((s) => s.score === null)) {
    await expect(rows.filter({ hasText: shop })).toContainText('Not ranked');
    await expect(rows.filter({ hasText: shop })).toContainText('Too little data');
  }

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download the data as JSON' }).click();
  expect((await download).url()).toBe(`${SITE}scorecard.json`); // the link works under the sub-path
  expect(otherRequests).toEqual([]);
});

test('the quality list shows every excluded row with its reason', async ({ page }) => {
  const excluded = results.quality.list.filter((item) => item.action === 'excluded');
  const list = page.getByRole('list', { name: 'Data quality list' }).getByRole('listitem');
  await expect(list).toHaveCount(excluded.length);
  await expect(list.first()).toContainText(excluded[0].reason);

  await page.getByLabel('Show').selectOption('');
  await expect(list).toHaveCount(results.quality.list.length);
});

test('on a phone the page does not scroll sideways and the week slider works by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const summary of await page.locator('summary').all()) await summary.click(); // the wide tables too
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  const [firstWeek] = results.weeks;
  await page.getByLabel(/Week starting/).press('Home');
  const { shop, score } = results.scorecard.find((s) => s.week_start === firstWeek);
  await expect(page.locator('.trend').filter({ hasText: shop }).locator('.readout')).toHaveText(score.toFixed(1));
});
