// The site and the dashboard share one address, so a file name must never run as code on either:
// it could take the sign-in of a team member who visits the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { publicTree, startServer } from '../dev/server.mjs';

const BAD = `<img src=x onerror="window.hacked=(window.hacked||0)+1">`;

test('names of files and folders are shown, never run', async () => {
  const { google, server, site } = await startServer({
    dist: 'node_modules/.admin-test',
    port: 0,
  });
  const module = google.sub(
    google.YEARS['Licence 1'],
    '2024-2025',
    `Folder ${BAD}`,
  );
  google.file(module, `File ${BAD}.pdf`);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      localStorage.setItem('csbouira_doctorat_announced', '1');
      document.addEventListener('DOMContentLoaded', () =>
        document
          .querySelectorAll(
            '[data-module="loader"], #doctoratAnnouncementModal, #appAnnouncementModal',
          )
          .forEach((e) => e.remove()),
      );
    });
    // Answers like the real API: everything, one year, or one path.
    await page.route('https://api.csbouira.xyz/**', (r) => {
      const asked = new URL(r.request().url()).searchParams;
      const tree = publicTree(google);
      const steps = (asked.get('path') || asked.get('year') || '')
        .split('>subfolders>')
        .filter(Boolean);
      const json = steps.reduce(
        (at, name, i) => (i ? at.subfolders[name] : at[name]),
        tree,
      );
      return r.fulfill({ json });
    });
    const safe = async (where) => {
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => window.hacked), undefined, where);
    };
    await page.goto(site + '/');
    await page
      .getByText('Licence 1', { exact: true })
      .locator('visible=true')
      .first()
      .click();
    await page
      .locator('#yearContent .surface-row', { hasText: '2024-2025' })
      .click();
    const folder = page.locator('#yearContent .surface-row', {
      hasText: 'Folder',
    });
    await folder.waitFor();
    await safe('folder name');
    assert.ok((await folder.innerText()).includes(BAD)); // shown exactly as it was written
    await folder.locator('.star-btn').click();
    await folder.click();
    const file = page.locator('#yearContent .surface-row', { hasText: 'File' });
    await file.waitFor();
    await safe('file name');
    await file.locator('button:has(.fa-star)').click();
    await page.goto(site + '/');
    await page.getByText('My Favorites').waitFor({ state: 'attached' });
    await safe('favourites');
    await page.evaluate(() => window.openSearchModal());
    await page.locator('#searchInput').fill('file img');
    await page.locator('#searchResults mark').first().waitFor();
    await safe('search');
    assert.ok((await page.locator('#searchResults').innerText()).includes(BAD));
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
});
