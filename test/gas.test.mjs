import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogle } from '../dev/google.mjs';

function start() {
  const g = createGoogle();
  const as = (code) => {
    const { token, me } = g.call({ action: 'login', code });
    const call = (action, body = {}) => g.call({ ...body, action, token });
    return Object.assign(call, { me, token });
  };
  const boss = as(g.code);
  const add = (role, years, by = boss) => {
    const { code, error, status } = by('addMember', {
      name: 'A ' + role,
      role,
      years,
    });
    return code ? as(code) : { error, status };
  };
  return { g, as, boss, add };
}

test('setup reports access, prints the code once, and can be run again', () => {
  const { g, boss } = start();
  assert.ok(g.logs.includes('Every folder and sheet is accessible.'));
  g.run('setup');
  assert.equal(g.logs.filter((l) => l.startsWith('Your code')).length, 1);
  assert.equal(boss.me.role, 'super');
  g.files.delete(g.YEARS['Licence 2']);
  g.run('setup');
  assert.match(g.logs.at(-1), /cannot open "Licence 2"/);
  g.run('newSuperCode');
  assert.equal(boss('me').status, 401); // the old code and its sessions stop working
});

test('nothing works without a valid session', () => {
  const { g, boss } = start();
  for (const token of [
    undefined,
    '',
    'x.y.z',
    boss.token.slice(0, -2) + 'AA',
    boss.token.replace(/\.\d+\./, '.9999999999999.'),
  ])
    assert.equal(g.call({ action: 'uploads', token }).status, 401);
  assert.equal(g.call({ action: 'login', code: 'WRONG' }).status, 401);
  assert.equal(boss('constructor').status, 404);
  assert.equal(boss('doesNotExist').status, 404);
});

test('who may do what', () => {
  const { add, boss, g } = start();
  const roles = {
    super: boss,
    moderator: add('moderator'),
    manager: add('manager'),
    publisher: add('publisher', ['Licence 1']),
  };
  const allowed = (action, body) =>
    Object.keys(roles).filter(
      (r) =>
        roles[r](action, typeof body === 'function' ? body(r) : body).status !==
        403,
    );
  assert.deepEqual(allowed('messages'), ['super', 'moderator', 'manager']);
  assert.deepEqual(allowed('reply', { id: 'none', reply: 'x' }), [
    'super',
    'moderator',
    'manager',
  ]);
  assert.deepEqual(allowed('seen', { id: 'none' }), [
    'super',
    'moderator',
    'manager',
  ]);
  assert.deepEqual(allowed('deleteMessage', { id: 'none' }), [
    'super',
    'moderator',
    'manager',
  ]);
  assert.deepEqual(allowed('team'), ['super', 'moderator']);
  assert.deepEqual(allowed('activity'), ['super', 'moderator']);
  assert.deepEqual(allowed('addMember', { name: 'x', role: 'moderator' }), [
    'super',
  ]);
  assert.deepEqual(allowed('addMember', { name: 'x', role: 'manager' }), [
    'super',
    'moderator',
  ]);
  assert.deepEqual(allowed('addMember', { name: 'x', role: 'super' }), []); // there is only one
  for (const role of ['publisher', 'manager', 'moderator'])
    for (const by of ['publisher', 'manager', 'moderator', 'super'])
      assert.equal(
        roles[by]('removeMember', { id: roles[role].me.id }).ok,
        by === 'super',
        `${by} removes ${role}`,
      );
  assert.equal(roles.manager('me').status, 401); // removed just now by the super user
  assert.equal(boss('removeMember', { id: boss.me.id }).status, 403);
  assert.equal(g.call({ action: 'login', code: g.code }).ok, true);
});

test('a moderator edits managers and publishers, never moderators or the super user', () => {
  const { add, boss, as } = start();
  const moderator = add('moderator');
  const other = add('moderator');
  const publisher = add('publisher', ['Licence 1'], moderator);
  for (const target of [other, boss, moderator]) {
    assert.equal(
      moderator('editMember', { id: target.me.id, name: 'x', role: 'manager' })
        .status,
      403,
    );
    assert.equal(moderator('newCode', { id: target.me.id }).status, 403);
  }
  assert.equal(
    moderator('editMember', {
      id: publisher.me.id,
      name: 'x',
      role: 'moderator',
    }).status,
    403,
  ); // no promotion to his own rank
  assert.equal(
    moderator('editMember', {
      id: publisher.me.id,
      name: 'Sara',
      role: 'publisher',
      years: ['Licence 2', 'nonsense'],
    }).ok,
    true,
  );
  assert.deepEqual(publisher('me').me.years, ['Licence 2']); // at once, without signing in again
  assert.equal(
    moderator('editMember', {
      id: publisher.me.id,
      name: 'Sara',
      role: 'publisher',
      years: [],
    }).status,
    400,
  );
  const { code } = moderator('newCode', { id: publisher.me.id });
  assert.equal(publisher('me').status, 401);
  assert.equal(as(code).me.name, 'Sara');
});

test('a publisher stays inside the years given', () => {
  const { g, add, boss } = start();
  const p = add('publisher', ['Licence 1']);
  const [l1, m1] = [g.YEARS['Licence 1'], g.YEARS['Master 1 GSI']];
  assert.deepEqual(
    p('list').folders.map((f) => f.name),
    ['Licence 1'],
  );
  assert.equal(boss('list').folders.length, 10);
  const other = g.sub(m1, 'S07', 'Cloud computing', 'Cours');
  const otherFile = g.file(other, 'secret.pdf');
  const mine = g.sub(l1, '2024-2025', 'S1', '1. ASD 1', 'Cours');
  const myFile = g.file(mine, 'mine.pdf');
  const refused = [
    ['list', { id: m1 }],
    ['list', { id: other }],
    ['mkdir', { parent: other, name: 'x' }],
    ['rename', { id: otherFile, name: 'x' }],
    ['trash', { ids: [otherFile] }],
    ['untrash', { ids: [otherFile] }],
    ['move', { ids: [otherFile], to: mine }],
    ['move', { ids: [myFile], to: other }],
    ['upload', { parent: other, fileName: 'a.pdf', data: 'QQ==' }],
    ['preview', { id: g.waiting[2] }],
    ['approve', { ids: [g.waiting[2]], to: mine }],
    ['approve', { ids: [g.waiting[0]], to: other }],
    ['reject', { ids: [g.waiting[2]] }],
    ['reject', { ids: [g.waiting[0], g.waiting[2]] }],
  ];
  const before = JSON.stringify([...g.files.values()]);
  for (const [action, body] of refused)
    assert.equal(p(action, body).status, 403, action);
  assert.equal(
    JSON.stringify([...g.files.values()]),
    before,
    'nothing changed',
  );
  const { waiting, reviewed } = p('uploads');
  assert.deepEqual(
    [...new Set([...waiting, ...reviewed].map((u) => u.year))],
    ['Licence 1'],
  );
  assert.ok([...waiting, ...reviewed].every((u) => !u.email)); // contact details are for the office
  assert.equal(
    p('move', {
      ids: [myFile],
      to: g.sub(l1, '2024-2025', 'S1', '1. ASD 1', 'TD'),
    }).ok,
    true,
  );
});

test('nobody reaches outside the library, nor changes a year folder', () => {
  const { g, boss } = start();
  const l1 = g.YEARS['Licence 1'];
  const privateFile = g.file('mydrive', 'private.pdf');
  for (const [action, body] of [
    ['list', { id: 'mydrive-not-an-id' }],
    ['trash', { ids: [privateFile] }],
    ['rename', { id: privateFile, name: 'x' }],
    ['preview', { id: privateFile }],
    ['list', { id: g.UPLOADS }],
    ['reject', { ids: [privateFile] }],
  ])
    assert.equal(boss(action, body).ok, false, action);
  for (const [action, body] of [
    ['rename', { id: l1, name: 'x' }],
    ['trash', { ids: [l1] }],
    ['move', { ids: [l1], to: g.YEARS['Licence 2'] }],
  ])
    assert.equal(boss(action, body).status, 403, action);
  assert.equal(g.files.get(privateFile).trashed, undefined);
  assert.equal(boss('trash', { ids: Array(51).fill('x') }).status, 400);
});

test('folders and files: create, upload, rename, move, delete, undo', () => {
  const { g, boss } = start();
  const s1 = g.sub(g.YEARS['Licence 1'], '2024-2025', 'S1');
  const { id } = boss('mkdir', { parent: s1, name: 'New module' });
  assert.equal(boss('mkdir', { parent: s1, name: 'new MODULE' }).status, 409);
  assert.deepEqual(
    boss('list', { id }).path.map((p) => p.name),
    ['Licence 1', '2024-2025', 'S1', 'New module'],
  );
  const up = boss('upload', {
    parent: id,
    fileName: 'a/b.pdf',
    mime: 'application/pdf',
    data: Buffer.from('hello').toString('base64'),
  });
  assert.equal(
    boss('upload', {
      parent: id,
      fileName: 'x.pdf',
      data: 'A'.repeat(36 * 1024 * 1024),
    }).status,
    413,
  );
  boss('rename', { id: up.id, name: 'Lesson' });
  assert.deepEqual(
    boss('list', { id }).files.map((f) => [f.name, f.size]),
    [['Lesson.pdf', 5]],
  );
  assert.equal(boss('move', { ids: [s1], to: id }).status, 400); // into itself
  boss('trash', { ids: [up.id] });
  assert.equal(boss('list', { id }).files.length, 0);
  boss('untrash', { ids: [up.id] });
  assert.equal(boss('list', { id }).files.length, 1);
  g.files.get(up.id).foreign = true;
  assert.match(boss('trash', { ids: [up.id] }).error, /another account/);
  assert.deepEqual(
    boss('activity').activity.map((a) => a.action),
    ['Undo delete', 'Delete', 'Rename', 'Upload', 'New folder'],
  );
});

test('uploads: still in the upload folder means waiting, the rest of the sheet is reviewed', () => {
  const { g, boss } = start();
  const { waiting, reviewed } = boss('uploads');
  assert.deepEqual(
    waiting.map((u) => [u.title, u.kind, u.module, u.year, u.semester, u.name]),
    [
      [
        'cloud chapter 2.pdf',
        'Cours',
        'cloud',
        'Master 1 GSI',
        'S1',
        'Karim Essai',
      ],
      ['corrigé asd 2025.pdf', 'Exam', 'ASD', 'Licence 1', 'S1', 'Lina Test'],
      ['examen asd 2025.pdf', 'Exam', 'ASD', 'Licence 1', 'S1', 'Lina Test'],
    ],
  );
  assert.deepEqual(
    reviewed.map((u) => [u.kind, u.module, u.status]),
    [
      ['Cours', 'BDD', 'Reviewed'],
      ['Examen', 'Analyse 1', 'Reviewed'],
    ],
  ); // both column orders understood
  // A file put in the folder by hand has no row, and is still shown.
  g.file(g.sub(g.UPLOADS, 'Licence 2', 'S2', 'BDD'), 'by hand.pdf');
  assert.deepEqual(
    boss('uploads')
      .waiting.filter((u) => u.title === 'by hand.pdf')
      .map((u) => [u.name, u.year, u.module]),
    [['', 'Licence 2', 'BDD']],
  );
});

test('approve moves files to the site, reject can be undone, and the sheet remembers', () => {
  const { g, boss } = start();
  const to = g.sub(
    g.YEARS['Licence 1'],
    '2024-2025',
    'S1',
    '1. ASD 1',
    'Exams',
  );
  const [a, b, c] = g.waiting;
  assert.equal(g.files.get(a).shared, undefined);
  boss('preview', { id: a });
  assert.equal(g.files.get(a).shared, 'anyone');
  assert.equal(g.files.get(b).shared, undefined); // only the one that was opened
  assert.equal(boss('approve', { ids: [a], to, name: 'Exam 2025' }).ok, true);
  assert.deepEqual(
    [g.files.get(a).name, g.files.get(a).parents],
    ['Exam 2025.pdf', [to]],
  );
  boss('reject', { ids: [b, c] });
  let list = boss('uploads');
  assert.equal(list.waiting.length, 0);
  assert.deepEqual(
    list.reviewed.slice(0, 3).map((u) => [u.status, u.by]),
    [
      ['Rejected', 'Super user'],
      ['Rejected', 'Super user'],
      ['Approved', 'Super user'],
    ],
  );
  boss('unreject', { ids: [b, c] });
  list = boss('uploads');
  assert.equal(list.waiting.length, 2);
  assert.deepEqual(
    g.books.get(g.UPLOAD_SHEET.id).getSheets()[0].rows[0].slice(7),
    ['Files', 'Status', 'Reviewed by', 'Reviewed on'],
  );
  assert.equal(boss('approve', { ids: [a], to }).status, 403); // no longer waiting
});

test('waiting files are found with few requests, however many folders', () => {
  const { g, boss } = start();
  for (let i = 0; i < 90; i++)
    g.file(
      g.sub(g.UPLOADS, 'Licence 2', 'S' + ((i % 2) + 1), 'Module ' + i),
      i + '.pdf',
    );
  const before = g.requests();
  assert.equal(boss('uploads').waiting.length, 93);
  assert.ok(g.requests() - before <= 8, String(g.requests() - before));
});

test('messages: read, reply once by email, delete', () => {
  const { g, boss } = start();
  const { messages } = boss('messages');
  assert.deepEqual(
    messages.map((m) => m.name),
    ['Karim Essai', 'Lina Test'],
  );
  const { id } = messages[1];
  assert.equal(boss('reply', { id, reply: ' ' }).status, 400);
  assert.equal(boss('reply', { id, reply: '=Yes, <soon>' }).ok, true);
  assert.equal(boss('reply', { id, reply: 'again' }).status, 409);
  assert.equal(g.outbox.length, 1);
  assert.deepEqual(
    [g.outbox[0].to, g.outbox[0].replyTo],
    ['lina@example.com', 'csbouira@proton.me'],
  );
  assert.ok(
    g.outbox[0].htmlBody.includes('=Yes, &lt;soon&gt;') &&
      g.outbox[0].htmlBody.includes('&lt;b&gt;ASD 2'),
  );
  assert.deepEqual(boss('messages').messages[1].reply, '=Yes, <soon>'); // text, not a formula
  boss('deleteMessage', { id });
  assert.deepEqual(
    boss('messages').messages.map((m) => m.name),
    ['Karim Essai'],
  );
});

test('messages: seen without a reply, and back, whatever was written first', () => {
  const { g, boss } = start();
  const [karim, lina] = boss('messages').messages;
  boss('seen', { id: karim.id, seen: true });
  boss('reply', { id: lina.id, reply: 'Hello' }); // its titles are still added
  assert.deepEqual(
    boss('messages').messages.map((m) => [m.seen, m.reply]),
    [
      ['Super user', ''],
      ['', 'Hello'],
    ],
  );
  const [head] = g.books.get(g.CONTACT_SHEET.id).getSheets()[0].rows;
  assert.deepEqual(head.slice(4), [
    'Reply',
    'Replied by',
    'Replied on',
    'Seen by',
  ]);
  boss('seen', { id: karim.id, seen: false });
  assert.equal(boss('messages').messages[0].seen, '');
});
