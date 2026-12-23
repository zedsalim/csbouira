import { CONFIG } from '../config.js';

/* A value any component can follow with use(value) (ui.jsx). */
export function observable(value) {
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      value = next;
      listeners.forEach((l) => l(next));
    },
    listen(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/* ---------- who is signed in ---------- */

const KEY = 'csbouira_admin';
const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};
export const session = observable(saved()); // { token, me: { id, name, role, years } }
session.listen((s) =>
  s
    ? localStorage.setItem(KEY, JSON.stringify(s))
    : localStorage.removeItem(KEY),
);

/** Calls gas/Code.gs. Sent as plain text: Apps Script cannot answer the browser's check for other types. */
export async function call(action, body = {}) {
  if (!CONFIG.api.admin)
    throw new Error('The dashboard is not connected yet. See gas/README.md.');
  const token = session.get()?.token;
  let result;
  try {
    const response = await fetch(CONFIG.api.admin, {
      method: 'POST',
      body: JSON.stringify({ ...body, action, token }),
    });
    result = await response.json();
  } catch {
    throw new Error(
      navigator.onLine
        ? 'Google did not answer. Please try again.'
        : 'You are offline.',
    );
  }
  if (result.ok) return result;
  if (result.status === 401 && token) session.set(null);
  throw new Error(result.error || 'Something went wrong. Please try again.');
}

/* ---------- folders ---------- */

const folders = new Map(); // id → what it holds, as last seen in Drive

/** What is known of a folder now, without waiting: seen before, or from the public API (a few minutes old). */
export const known = (id) => folders.get(id) || tree.get()?.get(id);

export async function openFolder(id) {
  const folder = await call('list', { id });
  folders.set(id, folder);
  return folder;
}
export const forgetFolders = () => folders.clear();

/** The whole library from the public API: id → { id, name, path, folders, files }. For searching and suggesting. */
export const tree = observable(null);
export async function loadTree() {
  if (tree.get()) return;
  const data = await (await fetch(CONFIG.api.base)).json();
  tree.set(buildTree(data));
}

export function buildTree(data) {
  const all = new Map();
  const idOf = (link) => link?.match(/[-\w]{25,}/)?.[0];
  const add = (name, node, parents) => {
    const id = idOf(node.link);
    if (!id) return null;
    const folder = { id, name, path: [...parents, { id, name }] };
    all.set(id, folder);
    folder.folders = Object.entries(node.subfolders || {})
      .map(([n, sub]) => add(n, sub, folder.path))
      .filter(Boolean)
      .map((f) => ({ id: f.id, name: f.name }));
    folder.files = (node.files || []).map((f) => ({
      id: idOf(f.previewLink),
      name: f.name,
    }));
    return folder;
  };
  for (const [year, node] of Object.entries(data))
    if (!year.startsWith('_')) add(year, node, []);
  return all;
}

/* ---------- messages at the bottom of the screen, and "are you sure?" ---------- */

export const toast = observable(null);
let timer;
export function notify(text, { bad, action, onAction } = {}) {
  clearTimeout(timer);
  toast.set({ text, bad, action, onAction });
  timer = setTimeout(() => toast.set(null), action || bad ? 9000 : 4000);
}

export const question = observable(null);
/** Resolves to true only if the action is pressed. */
export const ask = (title, text, action, { safe } = {}) =>
  new Promise((resolve) => {
    question.get()?.answer(false);
    question.set({
      title,
      text,
      action,
      safe,
      answer(yes) {
        question.set(null);
        resolve(yes);
      },
    });
  });

/* ---------- changes ---------- */

export const busy = observable(null); // the change now running: its action and what it was given
export const round = observable(0); // goes up after every change: whoever shows data reads it again

/** What the last change took off the lists: hidden at once, without waiting for Google to answer again. */
export let gone = [];
/** The same for one thing that changed: its id and new values. */
export let changed = null;
const TAKES_AWAY = [
  'trash',
  'move',
  'approve',
  'reject',
  'deleteMessage',
  'removeMember',
];

export async function change(action, body, message, options) {
  busy.set({ ...body, action });
  try {
    const result = await call(action, body);
    forgetFolders();
    gone = TAKES_AWAY.includes(action) ? body.ids || [body.id] : [];
    changed = result.changed;
    round.set(round.get() + 1);
    if (message) notify(message, options);
    return result;
  } catch (err) {
    notify(err.message, { bad: true });
    return null;
  } finally {
    busy.set(null);
  }
}
