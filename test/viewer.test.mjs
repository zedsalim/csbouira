// Web pages and notebooks are drawn by the site itself. They are uploaded by students, so they
// must never reach the site around them; and when they cannot be read, Drive's preview is shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { publicTree, startServer } from '../dev/server.mjs';

const PAGE = `<!DOCTYPE html><html><head><title>x</title></head><body>
<a href="#end">to the end</a><p id="ran">no</p><p id="reach">no</p>
<div style="height:3000px"></div><h2 id="end">The end</h2>
<script>
  document.getElementById('ran').textContent = 'script ran';
  try { parent.document.title = 'hacked'; localStorage.x = 1; }
  catch (e) { document.getElementById('reach').textContent = 'kept out'; }
  try { top.location = 'https://evil.test/'; } catch (e) {}
</script></body></html>`;

const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  cells: [
    {
      cell_type: 'markdown',
      source: [
        '# TP 1\n',
        '**bold** [link](https://example.com) ![p](attachment:a.png)',
      ],
      attachments: { 'a.png': { 'image/png': 'iVBORw0KGgo=' } },
    },
    {
      cell_type: 'code',
      execution_count: 3,
      source: 'print("<b>hi</b>")',
      outputs: [
        { output_type: 'stream', text: ['<b>hi</b>\n'] },
        {
          output_type: 'execute_result',
          data: {
            'text/html': [
              '<table><tr><td>42</td></tr></table><script>document.body.textContent="ran"</script>',
            ],
            'text/plain': 'plain form',
          },
        },
        {
          output_type: 'display_data',
          data: { 'image/png': 'iVBORw0KGgo=\n' },
        },
        {
          output_type: 'error',
          ename: 'E',
          evalue: 'v',
          traceback: ['\u001b[0;31mValueError\u001b[0m: bad'],
        },
      ],
    },
  ],
});

test('web pages and notebooks are shown, locked away from the site', async () => {
  const { google, server, site } = await startServer({
    dist: 'node_modules/.admin-test',
    port: 0,
  });
  const folder = google.sub(google.YEARS['Licence 1'], 'Viewer');
  const answers = {
    '1-page.html': PAGE,
    '2-notes.ipynb': NOTEBOOK,
    '3-broken.ipynb': '{"cells":',
    '4-missing.html': null,
    '5-slow.html': 'slow',
    '6-course.pdf': null,
  };
  for (const name of Object.keys(answers)) google.file(folder, name);

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('csbouira_doctorat_announced', '1');
      localStorage.setItem('csbouira_android_app_announced', '1');
      document.addEventListener('DOMContentLoaded', () =>
        document.querySelector('[data-module="loader"]')?.remove(),
      );
    });
    await page.route('https://drive.google.com/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: 'Drive preview' }),
    );
    const asked = [];
    await page.route('https://api.csbouira.xyz/**', async (r) => {
      const url = new URL(r.request().url());
      if (url.pathname === '/api/file') {
        const { name } = google.files.get(url.searchParams.get('id'));
        asked.push(name);
        if (name === '5-slow.html')
          await new Promise((ok) => setTimeout(ok, 700));
        return answers[name] === null
          ? r.fulfill({ status: 404, json: {} })
          : r
              .fulfill({
                contentType: 'text/plain; charset=utf-8',
                body: answers[name],
              })
              .catch(() => {});
      }
      const steps = (
        url.searchParams.get('path') ||
        url.searchParams.get('year') ||
        ''
      )
        .split('>subfolders>')
        .filter(Boolean);
      return r.fulfill({
        json: steps.reduce(
          (at, name, i) => (i ? at.subfolders[name] : at[name]),
          publicTree(google),
        ),
      });
    });

    await page.goto(site + '/');
    await page.evaluate(() => window.openYear('Licence 1'));
    await page
      .locator('#yearContent .surface-row', { hasText: 'Viewer' })
      .click();
    const open = (name) =>
      page
        .locator('#yearContent .surface-row', { hasText: name })
        .locator('[title="View"]')
        .click();
    const close = () => page.locator('#fileModal [title="Close"]').click();
    const frame = page.frameLocator('#fileViewer');
    const next = () => page.locator('#nextFileBtn').click();

    // A web page runs, but cannot touch the site.
    await open('1-page.html');
    await frame.getByText('script ran').waitFor();
    await frame.getByText('kept out').waitFor();
    assert.ok(page.url().startsWith(site));
    assert.notEqual(await page.title(), 'hacked');
    assert.equal(await page.evaluate(() => localStorage.x), undefined);
    assert.ok(
      !(await page.locator('#fileViewer').getAttribute('sandbox')).includes(
        'allow-same-origin',
      ),
    );
    assert.equal(await page.locator('#fileViewerLoading').isVisible(), false);

    // Its links to a part of the page stay in the page.
    // (A click is lost while the window is still sliding open.)
    await page
      .locator('#fileModal .modal-box')
      .evaluate((box) =>
        Promise.all(box.getAnimations().map((a) => a.finished)),
      );
    await frame.getByText('to the end').click();
    const inFrame = await (
      await page.locator('#fileViewer').elementHandle()
    ).contentFrame();
    await inFrame.waitForFunction(() => window.scrollY > 500);
    assert.equal(await frame.locator('#ran').innerText(), 'script ran');

    // A notebook: texts, code, results, pictures and errors, and no script.
    await next();
    await frame.getByRole('heading', { name: 'TP 1' }).waitFor();
    const text = await frame.locator('body').innerText();
    for (const part of [
      'In [3]',
      'print("<b>hi</b>")',
      '42',
      'ValueError: bad',
    ])
      assert.ok(text.includes(part), part);
    assert.ok(!text.includes('plain form'));
    assert.equal(
      await frame
        .locator('img[src^="data:image/png;base64,iVBORw0KGgo="]')
        .count(),
      2,
    );
    assert.equal(
      await frame.getByText('link').getAttribute('target'),
      '_blank',
    );
    assert.ok(
      !(await page.locator('#fileViewer').getAttribute('sandbox')).includes(
        'allow-scripts',
      ),
    );

    // What cannot be read or found falls back to Drive, which needs its rights back.
    for (const name of ['3-broken.ipynb', '4-missing.html']) {
      await next();
      await frame.getByText('Drive preview').waitFor();
      assert.equal(await page.locator('#modalTitle').innerText(), name);
      assert.equal(
        await page.locator('#fileViewer').getAttribute('sandbox'),
        null,
      );
    }

    // A slow page does not replace the file opened after it.
    await next();
    await page.locator('#fileViewerLoading').waitFor();
    await next();
    await frame.getByText('Drive preview').waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await frame.locator('body').innerText(), 'Drive preview');
    assert.equal(await page.locator('#fileViewerLoading').isVisible(), false);
    assert.ok(!asked.includes('6-course.pdf')); // straight from Drive, as before

    // Closing stops the page.
    await close();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#fileViewer').getAttribute('src'), null);
    await open('1-page.html');
    await frame.getByText('script ran').waitFor();
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
});
