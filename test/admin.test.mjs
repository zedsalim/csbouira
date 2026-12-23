// The built dashboard in a real Chrome, against the real gas/Code.gs and a pretend Google.
// SHOTS=<folder> also saves screenshots.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { publicTree, startServer } from '../dev/server.mjs';

let browser;
const servers = [];
const phone = {
  viewport: { width: 360, height: 740 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const desktop = { viewport: { width: 1200, height: 800 } };

before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  for (const s of servers) {
    s.close();
    s.closeAllConnections();
  }
});

/** Each test has its own Google, so they can run at the same time. */
async function start(role = 'super', years, options = desktop) {
  const { google, server, site } = await startServer({
    dist: 'node_modules/.admin-test',
    port: 0,
  });
  servers.push(server);
  let { code } = google;
  if (role !== 'super') {
    const { token } = google.call({ action: 'login', code });
    ({ code } = google.call({
      action: 'addMember',
      token,
      name: 'Sara',
      role,
      years,
    }));
  }
  const page = await (await browser.newContext(options)).newPage();
  page.setDefaultTimeout(8000);
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(String(e)));
  await page.route('https://api.csbouira.xyz/**', (r) =>
    r.fulfill({ json: publicTree(google) }),
  );
  await page.route('https://drive.google.com/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<body style="background:#fff;font:30px sans-serif">PDF ${r.request().url().split('/')[5]}`,
    }),
  );
  await page.goto(site + '/admin');
  await page.getByLabel('Your code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Files' }).waitFor();
  return { page, google, site };
}
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
};
const fits = async (page) =>
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    'page scrolls sideways',
  );
const row = (page, name) =>
  page.locator('.rows > li', { hasText: name }).first();
const openPath = async (page, ...names) => {
  for (const name of names)
    await page.locator('main .row-main', { hasText: name }).first().click();
};

describe('at the same time', { concurrency: 6 }, () => {
  test('files: browse, create, upload, rename, move, delete and undo, back button', async () => {
    const { page, google } = await start();
    await row(page, 'Concours Doctorat').waitFor();
    assert.equal(await page.locator('.rows > li').count(), 10);
    assert.equal(
      await page.getByRole('button', { name: 'New folder' }).count(),
      0,
    ); // the years themselves are fixed
    await shot(page, 'years');
    await openPath(page, 'Licence 1', '2024-2025', 'S1');
    await page.getByRole('button', { name: 'New folder' }).click();
    await page.getByLabel('Folder name').fill('4. STRM 1');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByText('Created “4. STRM 1”').waitFor();
    await openPath(page, '4. STRM 1');
    await page.getByText('This folder is empty').waitFor();
    await page.locator('input[type=file]').setInputFiles([
      {
        name: 'cours.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF'),
      },
      {
        name: 'big.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.alloc(25 * 1024 * 1024 + 1),
      },
    ]);
    await page.getByText('Larger than 25 MB').waitFor();
    await page.getByRole('button', { name: 'Hide' }).click();
    await page.getByRole('button', { name: 'Rename cours.pdf' }).click();
    await page.locator('dialog[open]').getByLabel('Name').fill('Chapter 1');
    await page.getByRole('button', { name: 'Save' }).click();
    await row(page, 'Chapter 1.pdf').waitFor();
    await page.getByRole('button', { name: 'Move Chapter 1.pdf' }).click();
    const dialog = page.locator('dialog[open]');
    assert.equal(
      await dialog
        .getByRole('button', { name: 'Choose another folder' })
        .isDisabled(),
      true,
    );
    await dialog
      .getByPlaceholder('Search for a module or folder')
      .fill('analyse cours');
    await dialog.locator('.row-main', { hasText: 'Cours' }).click();
    await shot(page, 'move');
    await dialog.getByRole('button', { name: 'Move to “Cours”' }).click();
    await page.getByText('Moved to “Cours”').waitFor();
    await page.getByText('This folder is empty').waitFor();
    await page.getByTitle('Dashboard home').click(); // the logo stays in the dashboard
    await row(page, 'Concours Doctorat').waitFor();
    assert.equal(
      await page.getByRole('link', { name: 'View site' }).getAttribute('href'),
      '/',
    );
    await page.goBack();
    await page.goBack();
    await row(page, '2. Analyse 1').waitFor();
    await openPath(page, '2. Analyse 1', 'Cours');
    await shot(page, 'files');
    await page.getByLabel('Select Chapter 1.pdf').check();
    await page
      .locator('.toolbar')
      .getByRole('button', { name: 'Delete' })
      .click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Delete' })
      .click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByText('Restored').waitFor();
    await openPath(page, 'Chapter 1.pdf');
    await page.frameLocator('.preview iframe').getByText('PDF').waitFor();
    assert.equal(
      [...google.files.values()].find((f) => f.name === 'Chapter 1.pdf')
        .trashed,
      false,
    );
    assert.deepEqual(page.problems, []);
  });

  test('uploads: preview, approve where suggested, approve several, reject and undo, history', async () => {
    const { page, google } = await start();
    await page.getByRole('link', { name: /Student uploads 3/ }).click();
    await page.locator('.panel').first().waitFor();
    await fits(page);
    await shot(page, 'uploads');
    const card = (name) => page.locator('li.panel', { hasText: name });
    await card('cloud chapter 2')
      .getByRole('button', { name: 'Preview' })
      .click();
    const preview = page.locator('dialog.preview');
    await preview.frameLocator('iframe').getByText('PDF').waitFor();
    assert.equal(google.files.get(google.waiting[2]).shared, 'anyone');
    await shot(page, 'preview');
    await preview.getByRole('button', { name: 'Approve' }).click();
    const dialog = page.locator('dialog.modal[open]');
    await dialog
      .locator('.destination', {
        hasText: 'Master 1 GSI › S07 › Cloud computing › Cours',
      })
      .waitFor();
    await dialog.getByLabel('File name on the site').fill('Chapter 2');
    await shot(page, 'approve');
    await dialog.getByRole('button', { name: 'Approve and publish' }).click();
    await page
      .getByText('Published in Master 1 GSI › S07 › Cloud computing › Cours')
      .waitFor();
    await preview.waitFor({ state: 'detached' });
    const parentOf = (id) =>
      google.files.get(google.files.get(id).parents[0]).name;
    assert.deepEqual(
      [google.files.get(google.waiting[2]).name, parentOf(google.waiting[2])],
      ['Chapter 2.pdf', 'Cours'],
    );
    await page.getByLabel('Select all').check();
    await page.getByText('2 selected').waitFor();
    await page
      .locator('.toolbar')
      .getByRole('button', { name: 'Reject' })
      .click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Reject' })
      .click();
    await page.getByText('Everything is reviewed').waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await card('corrigé asd').waitFor();
    await page.getByLabel('Select all').check();
    await page
      .locator('.toolbar')
      .getByRole('button', { name: 'Approve' })
      .click();
    await dialog
      .locator('.destination', { hasText: '1. ASD 1 › Exams' })
      .waitFor();
    await dialog.getByRole('button', { name: 'New folder here' }).click();
    await dialog.getByLabel('Folder name').fill('2025');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await dialog.locator('.destination', { hasText: 'Exams › 2025' }).waitFor();
    await dialog.getByRole('button', { name: 'Approve and publish' }).click();
    await page.getByText('Everything is reviewed').waitFor();
    assert.equal(parentOf(google.waiting[0]), '2025');
    await page.getByRole('button', { name: /^Reviewed/ }).click();
    assert.equal(await page.locator('.rows > li').count(), 5); // three now, two from before the dashboard
    await page.getByText('Approved by Super user').first().waitFor();
    await shot(page, 'history');
    await page.getByLabel('Year').selectOption('Licence 2');
    assert.equal(await page.locator('.rows > li').count(), 1);
    assert.deepEqual(page.problems, []);
  });

  test('messages: reply and delete; the text is shown, never run', async () => {
    const { page, google } = await start('manager');
    assert.equal(await page.getByRole('link', { name: 'Members' }).count(), 0);
    await page.getByRole('link', { name: /Messages 2/ }).click();
    const card = page.locator('.panel', { hasText: 'Lina Test' });
    const other = page.locator('.panel', { hasText: 'Karim' });
    await other.getByRole('button', { name: 'Seen' }).click();
    await other.getByText('Seen by Sara').waitFor();
    await page.getByRole('link', { name: /Messages 1/ }).waitFor();
    assert.match(await page.locator('.panel').first().innerText(), /Lina/); // new ones first
    await shot(page, 'seen');
    await other.getByRole('button', { name: 'Mark as new' }).click();
    await page.getByRole('link', { name: /Messages 2/ }).waitFor();
    await card.getByText('<b>ASD 2</b>').waitFor();
    await card.getByRole('button', { name: 'Reply' }).click();
    await page.getByLabel('Your reply').fill('Yes, it is in S2.');
    await shot(page, 'reply');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await card.getByText('Reply by Sara').waitFor();
    assert.equal(google.outbox.length, 1);
    await page
      .locator('.panel', { hasText: 'Karim' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Delete' })
      .click();
    await page.getByText('Message deleted').waitFor();
    await page
      .locator('.panel', { hasText: 'Karim' })
      .waitFor({ state: 'detached' });
    assert.equal(await page.locator('.panel').count(), 1);
    await shot(page, 'messages');
    assert.deepEqual(page.problems, []);
  });

  test('members: the super user adds, edits and removes; a removed member is signed out', async () => {
    const { page, google, site } = await start();
    await page.getByRole('link', { name: 'Members' }).click();
    await page.getByRole('button', { name: 'Add member' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByLabel('Name').fill('Yacine');
    assert.equal(
      await dialog
        .getByRole('button', { name: 'Add and get their code' })
        .isDisabled(),
      true,
    ); // a publisher needs a year
    await dialog.getByLabel('Licence 2').check();
    await dialog.getByLabel('Licence 3 SI').check();
    await shot(page, 'member');
    await dialog
      .getByRole('button', { name: 'Add and get their code' })
      .click();
    const code = await page.locator('code').innerText();
    await page.getByText('Publisher: Licence 2, Licence 3 SI').waitFor();
    await shot(page, 'members');
    await page.getByRole('button', { name: 'Light mode' }).click();
    assert.equal(await page.evaluate(() => localStorage.theme), 'csb-light');
    await shot(page, 'members-light');
    await page.getByRole('link', { name: /Messages/ }).click();
    await shot(page, 'messages-light');
    await page.getByRole('link', { name: 'Members' }).click();
    const other = await (await browser.newContext(phone)).newPage();
    await other.route('https://api.csbouira.xyz/**', (r) =>
      r.fulfill({ json: publicTree(google) }),
    );
    await other.goto(site + '/admin');
    await other.getByLabel('Your code').fill(code.toLowerCase());
    await other.getByRole('button', { name: 'Sign in' }).click();
    await row(other, 'Licence 3 SI').waitFor();
    await page.getByRole('button', { name: 'Remove Yacine' }).click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Remove' })
      .click();
    await page.getByText('Yacine was removed').waitFor();
    await other.getByRole('button', { name: 'Refresh' }).click();
    await other.getByLabel('Your code').waitFor();
    await page.getByRole('link', { name: 'Activity' }).click();
    await page.getByText('Remove a member').waitFor();
    assert.deepEqual(page.problems, []);
  });

  test('a moderator can add managers and publishers only, and removes nobody', async () => {
    const { page } = await start('moderator');
    await page.getByRole('link', { name: 'Members' }).click();
    await page.getByText('Sara (you)').waitFor();
    assert.equal(
      await page.getByRole('button', { name: /^(Remove|Edit)/ }).count(),
      0,
    );
    await page.getByRole('button', { name: 'Add member' }).click();
    assert.deepEqual(
      await page.locator('dialog[open] .choice b').allInnerTexts(),
      ['Manager', 'Publisher'],
    );
  });

  test('a publisher on a phone sees only their years, and no messages', async () => {
    const { page } = await start('publisher', ['Master 1 GSI'], phone);
    await row(page, 'Master 1 GSI').waitFor();
    assert.equal(await page.locator('.rows > li').count(), 1);
    assert.deepEqual(
      (await page.locator('.tabs-line a').allInnerTexts()).map((t) =>
        t.replace(/\s*\d+$/, '').trim(),
      ),
      ['Files', 'Student uploads'],
    );
    await fits(page);
    await page.getByRole('link', { name: /Student uploads 1/ }).click();
    await page.locator('.panel', { hasText: 'cloud chapter 2' }).waitFor();
    assert.equal(await page.getByText('karim@example.com').count(), 0);
    await fits(page);
    await shot(page, 'publisher-phone');
    await page.getByRole('button', { name: 'Approve' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog
      .getByPlaceholder('Search for a module or folder')
      .fill('cours');
    assert.equal(
      await dialog.locator('.row-main', { hasText: 'Licence' }).count(),
      0,
    ); // other years cannot even be searched
    await dialog.getByPlaceholder('Search for a module or folder').fill('');
    await shot(page, 'approve-phone');
    await page.evaluate(() => {
      location.hash = 'messages';
    }); // an address typed by hand
    await fits(page);
    assert.equal(await page.getByText('Thank you for the site!').count(), 0);
    assert.deepEqual(page.problems, []);
  });

  test('what was handled disappears at once, even when Google is slow', async () => {
    const { page } = await start();
    await page.getByRole('link', { name: /Student uploads/ }).click();
    await page.locator('li.panel').first().waitFor();
    await page.route('**/gas', async (r) => {
      if (r.request().postDataJSON().action === 'uploads')
        await new Promise((ok) => setTimeout(ok, 4000));
      await r.continue();
    });
    await page.getByRole('button', { name: 'Reject' }).first().click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Reject' })
      .click();
    await page.getByText('Rejected 1 file').waitFor();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('li.panel').count(), 2);
  });

  for (const [name, options] of Object.entries({
    desktop,
    phone,
    small: { ...phone, viewport: { width: 320, height: 640 } },
  }))
    test(`the site has a button to the dashboard (${name})`, async () => {
      const { page, site } = await start('super', undefined, options);
      await page.goto(site + '/');
      await page
        .locator('[data-module="loader"]')
        .waitFor({ state: 'hidden', timeout: 15000 });
      await page.locator('#doctoratAnnouncementClose').click(); // shown on a first visit
      const button = page.getByRole('link', { name: 'Team dashboard' });
      const box = await button.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= options.viewport.width);
      await shot(page, 'site-' + name);
      await button.click();
      await page.getByRole('link', { name: 'Files' }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/admin');
    });

  test('a problem says so and can be tried again', async () => {
    const { page } = await start();
    await page.getByRole('link', { name: /Student uploads/ }).click();
    await page.locator('.panel').first().waitFor();
    await page.route('**/gas', (r) => r.abort());
    await page.getByRole('button', { name: 'Reject' }).first().click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Reject' })
      .click();
    await page.getByText('Google did not answer').waitFor();
    await page.unroute('**/gas');
    assert.equal(await page.locator('li.panel').count(), 3); // nothing vanished
  });
});
