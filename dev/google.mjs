// A tiny in-memory Google (Drive, Sheets, mail…) that runs the real gas/Code.gs, with made-up students,
// so the dashboard can be developed and tested without touching the real Drive.
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const FOLDER = 'application/vnd.google-apps.folder';

export function createGoogle() {
  const files = new Map();
  const properties = new Map();
  const cache = new Map();
  const books = new Map();
  const logs = [];
  const outbox = []; // e-mails are kept here, never sent
  let requests = 0; // asked of Drive
  const newId = () => '1' + crypto.randomBytes(24).toString('base64url');
  const signed = (buffer) => [...new Int8Array(buffer)]; // Apps Script bytes are signed
  const get = (id) =>
    files.get(id) ??
    (() => {
      throw new Error('File not found: ' + id);
    })();
  const copy = (f) => ({
    ...f,
    content: undefined,
    parents: [...f.parents],
    size: f.content ? String(f.content.length) : undefined,
    capabilities: { canAddChildren: true },
  });
  const trashed = (f) =>
    f.trashed || f.parents.some((p) => files.has(p) && trashed(files.get(p)));

  const Drive = {
    Files: {
      list({ q, pageSize, pageToken }) {
        requests++;
        const parents = [...q.matchAll(/'([^']+)' in parents/g)].map(
          (m) => m[1],
        );
        const all = [...files.values()].filter(
          (f) => !trashed(f) && f.parents.some((p) => parents.includes(p)),
        );
        const start = Number(pageToken || 0);
        return {
          files: all.slice(start, start + pageSize).map(copy),
          nextPageToken:
            start + pageSize < all.length
              ? String(start + pageSize)
              : undefined,
        };
      },
      get(id) {
        requests++;
        return copy(get(id));
      },
      create(meta, blob) {
        const file = {
          mimeType: blob?.type,
          ...meta,
          id: newId(),
          content: blob?.bytes,
          createdTime: new Date().toISOString(),
        };
        file.parents.forEach(get);
        files.set(file.id, file);
        return copy(file);
      },
      update(meta, id, _blob, { addParents, removeParents } = {}) {
        const file = get(id);
        if (file.foreign)
          throw new Error(
            'The user does not have sufficient permissions for this file.',
          );
        Object.assign(file, meta);
        if (removeParents)
          file.parents = file.parents.filter(
            (p) => !removeParents.split(',').includes(p),
          );
        if (addParents) file.parents.push(get(addParents).id);
        return copy(file);
      },
    },
    Permissions: {
      create: ({ type }, id) => {
        get(id).shared = type;
      },
    },
  };

  const cell = (v) =>
    typeof v === 'string' && v.startsWith("'")
      ? v.slice(1)
      : typeof v === 'string' && /^[=+]/.test(v)
        ? '#FORMULA!'
        : v;
  const makeSheet = (name, rows = []) => {
    let columns = Math.max(8, rows[0]?.length || 0);
    const width = () =>
      Math.max(
        0,
        ...rows.map(
          (r) => r.findLastIndex((v) => v !== '' && v !== undefined) + 1,
        ),
      );
    const sheet = {
      rows,
      setName(n) {
        name = n;
        return sheet;
      },
      getName: () => name,
      appendRow: (r) => {
        rows.push(r.map(cell));
        return sheet;
      },
      getLastRow: () => rows.length,
      getLastColumn: width,
      getMaxColumns: () => columns,
      insertColumnsAfter: (_, n) => {
        columns += n;
      },
      getDataRange: () => ({
        getValues: () =>
          rows.map((r) =>
            Array.from({ length: width() }, (_, i) => r[i] ?? ''),
          ),
      }),
      deleteRow: (n) => rows.splice(n - 1, 1),
      getRange(row, column, height, count) {
        if (column + count - 1 > columns)
          throw new Error('Those columns are out of bounds.');
        const range = {
          setNumberFormat: () => range,
          getValues: () => [
            Array.from(
              { length: count },
              (_, i) => rows[row - 1][column - 1 + i] ?? '',
            ),
          ],
          setValues: ([values]) => {
            values.forEach((v, i) => {
              rows[row - 1][column - 1 + i] = cell(v);
            });
            return range;
          },
        };
        return range;
      },
    };
    return sheet;
  };
  const makeBook = (id, sheets) => {
    books.set(id, {
      getId: () => id,
      getSheets: () => sheets,
      getSheetByName: (n) => sheets.find((s) => s.getName() === n) ?? null,
    });
    return books.get(id);
  };

  const context = vm.createContext({
    Drive,
    SpreadsheetApp: {
      create: () => makeBook(newId(), [makeSheet('Sheet1')]),
      openById: (id) =>
        books.get(id) ??
        (() => {
          throw new Error('No such spreadsheet');
        })(),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => properties.get(k) ?? null,
        setProperty: (k, v) => properties.set(k, v),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        put: (k, v) => cache.set(k, v),
        remove: (k) => cache.delete(k),
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 100 - outbox.length,
      sendEmail: (mail) => {
        outbox.push(mail);
      },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, text) =>
        signed(crypto.createHash(alg).update(text).digest()),
      computeHmacSha256Signature: (text, key) =>
        signed(crypto.createHmac('sha256', key).update(text).digest()),
      base64EncodeWebSafe: (bytes) =>
        Buffer.from(bytes)
          .toString('base64')
          .replaceAll('+', '-')
          .replaceAll('/', '_'),
      base64Decode: (text) => Buffer.from(text, 'base64'),
      newBlob: (bytes, type) => ({ bytes, type }),
    },
    console: {
      log: (m) => logs.push(m),
      error: (m) => logs.push('ERROR ' + m),
    },
  });
  vm.runInContext(
    fs.readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8') +
      '\n;globalThis.CONST = { YEARS, UPLOADS, UPLOAD_SHEET, CONTACT_SHEET };',
    context,
  );
  const { YEARS, UPLOADS, UPLOAD_SHEET, CONTACT_SHEET } = context.CONST;

  /* ---------- made-up content ---------- */
  files.set('mydrive', {
    id: 'mydrive',
    name: 'My Drive',
    mimeType: FOLDER,
    parents: [],
  });
  const folder = (id, name, parent = 'mydrive') => {
    files.set(id, {
      id,
      name,
      mimeType: FOLDER,
      parents: [parent],
      createdTime: '2026-01-01T00:00:00Z',
    });
    return id;
  };
  const sub = (parent, ...names) =>
    names.reduce(
      (p, name) =>
        [...files.values()].find(
          (f) => f.parents.includes(p) && f.name === name,
        )?.id ?? folder(newId(), name, p),
      parent,
    );
  const file = (parent, name, date = '2026-02-03T10:00:00.000Z') => {
    const id = newId();
    files.set(id, {
      id,
      name,
      mimeType: 'application/pdf',
      parents: [parent],
      content: Buffer.from('%PDF ' + name),
      createdTime: date,
    });
    return id;
  };
  for (const [name, id] of Object.entries(YEARS)) folder(id, name);
  folder(UPLOADS, 'CS Bouira Upload Files');
  for (const [module, ...kinds] of [
    ['1. ASD 1', 'Cours', 'TD', 'TP', 'Exams'],
    ['2. Analyse 1', 'Cours', 'TD', 'Exams'],
    ['3. Algèbre 1', 'Cours', 'Exams'],
  ])
    for (const k of kinds)
      sub(YEARS['Licence 1'], '2024-2025', 'S1', module, k);
  file(
    sub(YEARS['Licence 1'], '2024-2025', 'S1', '1. ASD 1', 'Cours'),
    'Chapitre 1.pdf',
  );
  for (const k of ['Cours', 'Exams', 'Résumés'])
    sub(YEARS['Master 1 GSI'], 'S07', 'Cloud computing', k);

  const people = [
    ['Lina Test', 'lina@example.com'],
    ['Karim Essai', 'karim@example.com'],
  ];
  const uploads = [
    [
      'Date',
      'Name',
      'Email',
      'Module',
      'File Type',
      'Grade',
      'Semestre',
      'Files',
    ],
  ];
  const waiting = [];
  const sent = (day, [name, email], kind, module, year, semester, fileName) => {
    const date = new Date(Date.UTC(2026, 1, day, 9));
    const id = file(
      sub(UPLOADS, year, semester, module),
      fileName,
      date.toISOString(),
    );
    waiting.push(id);
    uploads.push([
      date,
      name,
      email,
      kind,
      module,
      year,
      semester,
      `https://drive.google.com/file/d/${id}/view?usp=drivesdk`,
    ]); // the form's script writes type before module
  };
  uploads.push([
    new Date(Date.UTC(2025, 0, 5)),
    ...people[0],
    'Analyse 1',
    'Examen',
    'Licence 1',
    'S1',
    `https://drive.google.com/file/d/${newId()}/view?usp=drivesdk`,
  ]); // already moved away, old column order
  uploads.push([
    new Date(Date.UTC(2025, 0, 6)),
    ...people[1],
    'BDD',
    'Cours',
    'Licence 2',
    'S2',
    'https://firebasestorage.googleapis.com/v0/b/x/o/bdd.pdf?alt=media',
  ]);
  uploads.push(['', 'Only A Name', '', '', '', '', '', '']);
  sent(10, people[0], 'Exam', 'ASD', 'Licence 1', 'S1', 'examen asd 2025.pdf');
  sent(11, people[0], 'Exam', 'ASD', 'Licence 1', 'S1', 'corrigé asd 2025.pdf');
  sent(
    12,
    people[1],
    'Cours',
    'cloud',
    'Master 1 GSI',
    'S1',
    'cloud chapter 2.pdf',
  );
  makeBook(UPLOAD_SHEET.id, [makeSheet(UPLOAD_SHEET.tab, uploads)]);
  makeBook(CONTACT_SHEET.id, [
    makeSheet(CONTACT_SHEET.tab, [
      ['Date', 'Full Name', 'Email', 'Message'],
      [
        new Date(Date.UTC(2026, 1, 1)),
        ...people[0],
        'Hello,\nis there an exam for <b>ASD 2</b>?',
      ],
      [new Date(Date.UTC(2026, 1, 2)), ...people[1], 'Thank you for the site!'],
    ]),
  ]);

  const run = (name) => vm.runInContext(`${name}()`, context);
  run('setup');
  return {
    files,
    books,
    logs,
    outbox,
    YEARS,
    UPLOADS,
    UPLOAD_SHEET,
    CONTACT_SHEET,
    waiting,
    sub,
    file,
    run,
    newId,
    requests: () => requests,
    code: logs.find((l) => l.startsWith('Your code')).split(': ')[1],
    call: (body) =>
      JSON.parse(
        context.doPost({ postData: { contents: JSON.stringify(body) } }).text,
      ),
  };
}
