// The built site with a pretend Google behind the dashboard. Nothing real is touched.
//   npm run admin   → http://localhost:4174/admin (the code to sign in is printed)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGoogle } from './google.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
};

/** What the public API (csbouira-api) would say of the pretend Drive. */
export function publicTree(google) {
  const node = (id) => {
    const inside = [...google.files.values()].filter(
      (f) => f.parents.includes(id) && !f.trashed,
    );
    return {
      link: `https://drive.google.com/drive/folders/${id}`,
      files: inside
        .filter((f) => !f.mimeType.endsWith('folder'))
        .map((f) => ({
          name: f.name,
          previewLink: `https://drive.google.com/file/d/${f.id}/preview`,
        })),
      subfolders: Object.fromEntries(
        inside
          .filter((f) => f.mimeType.endsWith('folder'))
          .map((f) => [f.name, node(f.id)]),
      ),
    };
  };
  return {
    ...Object.fromEntries(
      Object.entries(google.YEARS).map(([name, id]) => [name, node(id)]),
    ),
    _fileCounts: {},
  };
}

export async function startServer({ dist, port }) {
  const google = createGoogle();
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/gas') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      return res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(google.call(JSON.parse(Buffer.concat(chunks)))));
    }
    const file = path.join(
      dist,
      pathname === '/'
        ? 'index.html'
        : path.extname(pathname)
          ? path.normalize(pathname)
          : pathname + '.html',
    );
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res
      .writeHead(200, {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      })
      .end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { google, server, site: `http://127.0.0.1:${server.address().port}` };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { site, google } = await startServer({
    dist: 'node_modules/.admin-test',
    port: 4174,
  });
  console.log(`${site}/admin   code: ${google.code}`);
}
