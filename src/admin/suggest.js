// Where does a student's file belong? Students type the module by hand ("ASD", "algo 1"),
// so the module's folder is found by likeness, then the folder of its kind inside it.

const SMALL = new Set([
  'et',
  'de',
  'des',
  'du',
  'la',
  'le',
  'les',
  'l',
  'd',
  'and',
  'of',
  'the',
  'pour',
  'en',
  'a',
]);

export const normalize = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\s*\d+\s*[.)-]\s*/, '') // "3. Algèbre 1"
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\b0+(\d)/g, '$1')
    .trim();

const pairs = (text) => {
  const t = text.replace(/ /g, '');
  return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) =>
    t.slice(i, i + 2),
  );
};

/** 0 to 1. */
export function likeness(a, b) {
  const [x, y] = [normalize(a), normalize(b)];
  if (!x || !y) return 0;
  if (x === y) return 1;
  const numbers = (t) => (t.match(/\d+/g) || []).join();
  // "Analyse 1" is not "Analyse 2", but "Analyse" may be either.
  const clash = numbers(x) && numbers(y) && numbers(x) !== numbers(y) ? 0.4 : 0;
  const words = (t) =>
    t.split(' ').filter((w) => !SMALL.has(w) && !/^\d+$/.test(w));
  const initials = (t) =>
    words(t)
      .map((w) => w[0])
      .join('');
  const bare = (t) => words(t).join('');
  if (bare(x) && bare(x) === bare(y)) return 0.95 - clash;
  const short = (one, other) =>
    words(one).length === 1 &&
    words(other).length > 1 &&
    bare(one) === initials(other);
  if (short(x, y) || short(y, x)) return 0.9 - clash;
  const [p, q] = [pairs(x), pairs(y)];
  const rest = [...q];
  const same = p.filter((pair) => {
    const i = rest.indexOf(pair);
    if (i >= 0) rest.splice(i, 1);
    return i >= 0;
  }).length;
  const dice = (2 * same) / (p.length + q.length || 1);
  const contained =
    words(x).length && words(x).every((w) => words(y).includes(w));
  return Math.max(dice, contained ? 0.8 : 0) - clash;
}

// The form says S1 or S2; folders count from the first year (S05) or start again.
const BEFORE = { 'Licence 1': 0, 'Licence 2': 2, 'Licence 3 SI': 4 };
const before = (year) =>
  BEFORE[year] ??
  (year.startsWith('Master 1') ? 6 : year.startsWith('Master 2') ? 8 : 0);

const KIND = {
  Cours: /^(cours|course|lectures?|chapitres?|lecons?)\b/,
  Summary: /^(resumes?|summar)/,
  TD: /^(series? )?tds?\b/,
  TP: /^(series? )?tps?\b/,
  Test: /^(tests?|interros?|interrogations?|controles?|evalperf)\b/,
  Exam: /^(exams?|examens?|emds?|rattrapages?)\b/,
};

/** Up to three folders, best first. */
export function suggest(tree, { year, semester, module, kind }) {
  if (!tree || !module) return [];
  const number = Number(semester?.match(/^S(\d+)$/i)?.[1]);
  const right = number && [number, number + before(year)];
  const found = [];
  for (const folder of tree.values()) {
    if (folder.path[0].name !== year || folder.path.length < 2) continue;
    let score = likeness(module, folder.name);
    if (score < 0.55) continue;
    for (const { name } of folder.path) {
      const s = name.match(/^S0?(\d+)$/i);
      if (s && right) score += right.includes(Number(s[1])) ? 0.15 : -0.3;
      const recent = name.match(/^20\w\w-20(\d\d)$/);
      if (recent) score += (Number(recent[1]) - 20) / 200; // among equals, the latest year
    }
    found.push({ folder, score });
  }
  found.sort(
    (a, b) => b.score - a.score || a.folder.path.length - b.folder.path.length,
  );
  const out = [];
  for (const { folder } of found) {
    const inner = folder.folders.find((f) =>
      KIND[kind]?.test(normalize(f.name)),
    );
    const best = inner ? tree.get(inner.id) : folder;
    if (!out.includes(best)) out.push(best);
    if (out.length === 3) break;
  }
  return out;
}
