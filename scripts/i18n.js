// Checks the app's translations against the English text in the source.
//
//   node scripts/i18n.js check            every src/i18n/<lang>.json has each key, with the same {placeholders}
//   node scripts/i18n.js keys out.json     writes the list of English keys
//
// Keys are the first argument of every tr('...') call, plus EXTRA: strings that reach tr()
// through a variable (chip labels, list items).
const ts = require('typescript');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EXTRA = [
  // welcome.tsx features
  'No ads, ever', 'Play offline', 'Live lyrics',
  // library.tsx tabs and sources, history.tsx tabs, app-log filters
  'Playlists', 'Songs', 'Downloads', 'Albums', 'Artists', 'History', 'This phone', 'Played', 'Searches', 'Warnings', 'Errors', 'All',
  // wrapped.tsx ranges
  'This week', 'This month', 'This year', 'All time',
];

function keys() {
  const out = new Set(EXTRA);
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f)) {
        const sf = ts.createSourceFile(p, fs.readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        (function v(n) {
          if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'tr') {
            const a = n.arguments[0];
            if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) out.add(a.text);
          }
          ts.forEachChild(n, v);
        })(sf);
      }
    }
  })(path.join(ROOT, 'src'));
  return [...out].sort();
}

const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'keys') {
  const k = keys();
  fs.writeFileSync(arg, JSON.stringify(k, null, 1));
  console.log(k.length, 'keys');
} else {
  const k = keys();
  const dir = path.join(ROOT, 'src/i18n');
  let bad = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const missing = k.filter((x) => !(x in d));
    const extra = Object.keys(d).filter((x) => !k.includes(x));
    const holesWrong = k.filter((x) => x in d && holes(d[x]) !== holes(x));
    const problems = missing.length + holesWrong.length;
    bad += problems;
    console.log(`${f}: ${Object.keys(d).length - extra.length}/${k.length}` + (missing.length ? `, ${missing.length} missing` : '') + (extra.length ? `, ${extra.length} unused` : '') + (holesWrong.length ? `, placeholders differ: ${holesWrong.slice(0, 5).join(' | ')}` : ''));
  }
  process.exit(bad ? 1 : 0);
}
