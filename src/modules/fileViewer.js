// Shows a file in the viewer window. Drive's own preview does it well for most types, but
// it shows web pages and notebooks as source code, so those are drawn here instead.
import { CONFIG } from '../config.js';

// These pages are uploaded by students, so they run locked away from the site: without
// `allow-same-origin` they cannot reach its storage or the sign-in of a team member.
const PAGE_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox';
// Notebooks are only read: no script at all.
const NOTEBOOK_SANDBOX = 'allow-popups allow-popups-to-escape-sandbox';

let opening = null; // the file being fetched, given up when another one is opened

/** An empty frame each time, so that nothing of the previous file (or its rights) is left. */
function putFrame(attributes = {}) {
  const old = document.getElementById('fileViewer');
  const frame = document.createElement('iframe');
  frame.id = old.id;
  frame.className = old.className;
  for (const [name, value] of Object.entries(attributes))
    frame.setAttribute(name, value);
  old.replaceWith(frame);
}

function setLoading(on) {
  document.getElementById('fileViewerLoading')?.classList.toggle('hidden', !on);
}

/** Links to a part of the page (#lesson-2) would otherwise open the site itself in the frame. */
function keepLinksInside(html) {
  const base = '<base href="about:srcdoc">';
  const head = /<head(\s[^>]*)?>/i;
  if (head.test(html)) return html.replace(head, (tag) => tag + base);
  const start = /^\s*(<!doctype[^>]*>)?\s*(<html(\s[^>]*)?>)?/i;
  return html.replace(start, (tags) => tags + base);
}

async function draw(name, text) {
  if (/\.ipynb$/i.test(name)) {
    const { notebookToHtml } = await import('./notebook.js');
    return { sandbox: NOTEBOOK_SANDBOX, srcdoc: notebookToHtml(text) };
  }
  return { sandbox: PAGE_SANDBOX, srcdoc: keepLinksInside(text) };
}

export async function showFile({ name, previewLink }) {
  clearViewer();
  const id = previewLink.match(/\/d\/([\w-]+)/)?.[1];
  if (!id || !/\.(html?|ipynb)$/i.test(name)) {
    putFrame({ src: previewLink });
    return;
  }

  const mine = (opening = new AbortController());
  setLoading(true);
  const tooLong = setTimeout(() => mine.abort(), 15000);
  let frame;
  try {
    const response = await fetch(`${CONFIG.api.file}?id=${id}`, {
      signal: mine.signal,
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    frame = await draw(name, await response.text());
  } catch {
    frame = { src: previewLink }; // the source code is better than nothing
  }
  clearTimeout(tooLong);
  if (opening !== mine) return;
  setLoading(false);
  putFrame(frame);
}

/** Also stops whatever the page was doing (sound, timers). */
export function clearViewer() {
  opening?.abort();
  opening = null;
  setLoading(false);
  putFrame();
}
