// Turns a Jupyter notebook into a page. It is shown in a frame where no script can run
// (fileViewer.js), so the HTML found in its texts and results is kept as it is.
import { marked } from 'marked';
import { escapeHtml } from '../utils/helpers.js';

const STYLE = `
  :root { color-scheme: light }
  * { box-sizing: border-box }
  body { margin: 0; background: #fff; color: #1f2937; font: 16px/1.6 system-ui, sans-serif }
  main { max-width: 900px; margin: 0 auto; padding: 24px 20px 64px }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.2em 0 .5em }
  a { color: #0369a1 }
  img, svg { max-width: 100%; height: auto }
  pre, code { font: 13.5px/1.55 ui-monospace, "DejaVu Sans Mono", Consolas, monospace }
  pre { margin: 0; padding: 12px 14px; overflow-x: auto }
  .text :not(pre) > code { background: #eef2f7; border-radius: 4px; padding: 1px 5px }
  .text pre { background: #f5f7fa; border-radius: 8px }
  .text blockquote { margin: 1em 0; padding-left: 14px; border-left: 3px solid #cbd5e1; color: #475569 }
  .cell { margin: 16px 0 }
  .count { font: 12px ui-monospace, monospace; color: #64748b; margin-bottom: 4px }
  .code { background: #f5f7fa; border: 1px solid #dbe2ea; border-left: 3px solid #0ea5e9; border-radius: 8px }
  .out { margin-top: 8px; overflow-x: auto }
  .out pre { max-height: 480px; overflow: auto }
  .bad pre { background: #fef2f2; color: #991b1b; border-radius: 8px }
  table { border-collapse: collapse; font-size: 14px }
  th, td { border: 1px solid #dbe2ea; padding: 5px 10px; text-align: left }
  th { background: #f5f7fa }
`;

// Texts are kept as one string or as a list of lines.
const join = (text) => (Array.isArray(text) ? text.join('') : (text ?? ''));
// eslint-disable-next-line no-control-regex
const plain = (text) => join(text).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const pre = (text) => `<pre>${escapeHtml(plain(text))}</pre>`;
const image = (type, data) =>
  `<img alt="" src="data:${escapeHtml(type)};base64,${escapeHtml(join(data).replace(/\s/g, ''))}">`;

/** A result comes in several forms; the richest one that can be shown here is used. */
function result(data = {}) {
  for (const type of ['image/png', 'image/jpeg', 'image/gif'])
    if (data[type]) return image(type, data[type]);
  if (data['image/svg+xml']) return join(data['image/svg+xml']);
  if (data['text/html']) return join(data['text/html']);
  if (data['text/markdown']) return marked.parse(join(data['text/markdown']));
  return data['text/plain'] ? pre(data['text/plain']) : '';
}

function output(out) {
  if (out.output_type === 'error')
    return `<div class="out bad">${pre(join(out.traceback?.join('\n')) || `${out.ename}: ${out.evalue}`)}</div>`;
  const html = out.output_type === 'stream' ? pre(out.text) : result(out.data);
  return html && `<div class="out">${html}</div>`;
}

function markdown(cell) {
  // Pictures pasted into a text are kept beside it, under a name.
  const source = join(cell.source).replace(
    /\(attachment:([^)\s]+)\)/g,
    (link, name) => {
      const [type, data] =
        Object.entries(cell.attachments?.[name] || {})[0] || [];
      return type
        ? `(data:${type};base64,${join(data).replace(/\s/g, '')})`
        : link;
    },
  );
  return `<div class="cell text">${marked.parse(source)}</div>`;
}

function code(cell) {
  const source = join(cell.source);
  const outputs = (cell.outputs || []).map(output).join('');
  if (!source.trim() && !outputs) return '';
  return `<div class="cell"><div class="count">In [${escapeHtml(cell.execution_count ?? ' ')}]</div><div class="code">${pre(source)}</div>${outputs}</div>`;
}

export function notebookToHtml(text) {
  const { cells } = JSON.parse(text);
  if (!Array.isArray(cells)) throw new Error('not a notebook we can read');
  const body = cells
    .map((cell) =>
      cell.cell_type === 'markdown'
        ? markdown(cell)
        : cell.cell_type === 'code'
          ? code(cell)
          : `<div class="cell">${pre(cell.source)}</div>`,
    )
    .join('')
    // Other sites refuse to open inside a frame.
    .replace(/<a (?=[^>]*href=["']?https?:)/gi, '<a target="_blank" ');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="about:srcdoc"><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}
