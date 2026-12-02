// DrugScan AI backend — zero dependencies, Node 18+
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data');
const EG_URL = process.env.EG_DRUGS_URL || 'https://raw.githubusercontent.com/mahmoudfalous/eg-drugs/main/data/eg_drugs.json';
let drugs = [];                 // Egyptian drugs (slim records)
const BC = new Map();           // barcode (leading zeros stripped) -> [drug records]
const bcKey = b => String(b || '').replace(/\D/g, '').replace(/^0+/, '');
const DD = new Map();           // "a|b" -> {s, ids}   (DDInter)
const CUR = new Map();          // curated demo explanations

// ---------- ingredient normalisation ----------
const SYN = { paracetamol: 'acetaminophen', 'acetylsalicylic acid': 'aspirin', salbutamol: 'albuterol', adrenaline: 'epinephrine', noradrenaline: 'norepinephrine', frusemide: 'furosemide', glibenclamide: 'glyburide', lignocaine: 'lidocaine', amoxycillin: 'amoxicillin', thyroxine: 'levothyroxine', 'vitamin c': 'ascorbic acid', rifampicin: 'rifampin', pethidine: 'meperidine' };
const SALT = /\b(hydrochloride|hcl|sulfate|sulphate|maleate|besylate|besilate|mesylate|tartrate|succinate|phosphate|acetate|citrate|fumarate|hydrobromide|dihydrate|trihydrate|monohydrate|anhydrous|sodium|potassium|calcium salt|micronized|extended release|er|sr)\b/g;
function norm(s) {
  s = String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[\d.]+\s*(mg|mcg|g|ml|iu|%)?/g, ' ').replace(SALT, ' ').replace(/[^a-z\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  return SYN[s] || s;
}
const comps = a => [...new Set(String(a || '').split(/[+,\/;]|\band\b/i).map(norm).filter(x => x.length > 2))];

// ---------- loading data ----------
function csv(t) {
  const r = []; let row = [], f = '', q = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = 0; } else f += c; }
    else if (c === '"') q = 1; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); r.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); r.push(row); }
  return r;
}
function loadDDInter() {
  const dir = path.join(DATA, 'ddinter'); DD.clear();
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter(x => /\.csv$/i.test(x))) {
    const rows = csv(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
    const h = (rows.shift() || []).map(x => x.trim().toLowerCase());
    const ia = h.findIndex(x => /drug.?a/.test(x)), ib = h.findIndex(x => /drug.?b/.test(x)), il = h.findIndex(x => /level|sever/.test(x));
    const da = h.findIndex(x => /ddinterid.?a/.test(x)), db = h.findIndex(x => /ddinterid.?b/.test(x));
    if (ia < 0 || ib < 0 || il < 0) { console.warn('Skipped (unknown columns):', f, h.join(',')); continue; }
    for (const r of rows) {
      const a = norm(r[ia]), b = norm(r[ib]); if (!a || !b) continue;
      const L = (r[il] || '').toLowerCase(), s = /major/.test(L) ? 3 : /moderate/.test(L) ? 2 : /minor/.test(L) ? 1 : 0;
      const k = [a, b].sort().join('|'), old = DD.get(k);
      if (!old || old.s < s) DD.set(k, { s, ids: [r[da], r[db]].filter(Boolean) });
    }
  }
  console.log('DDInter pairs loaded:', DD.size);
}
function loadCurated() {
  try { for (const x of JSON.parse(fs.readFileSync(path.join(DATA, 'curated.json'), 'utf8'))) CUR.set([norm(x.a), norm(x.b)].sort().join('|'), x); } catch (e) { }
}
async function loadDrugs() {
  const file = path.join(DATA, 'eg_drugs.json');
  try {
    if (!fs.existsSync(file)) {
      console.log('Downloading Egyptian drugs dataset (~36 MB) …');
      const res = await fetch(EG_URL); if (!res.ok) throw new Error('HTTP ' + res.status);
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    drugs = raw.map(d => {
      const en = (d.warnings_summary_en || '').trim(), ar = (d.warnings_summary || '').trim();
      return { id: d.id, name: d.name || '', arabic: d.arabic || '', active: d.active || '', company: d.company || '', price: d.price || '', barcode: String(d.barcode || ''), warn: en || ar ? { en, ar } : null, k: ((d.name || '') + '|' + (d.arabic || '') + '|' + (d.active || '')).toLowerCase() };
    });
    BC.clear();
    for (const d of drugs) { const k = bcKey(d.barcode); if (k.length >= 8) { if (!BC.has(k)) BC.set(k, []); BC.get(k).push(d); } }
    console.log('Egyptian drugs loaded:', drugs.length, '| with barcode:', BC.size);
  } catch (e) { console.warn('Could not load Egyptian drugs dataset:', e.message); }
}

// ---------- logic ----------
function search(q) {
  q = String(q || '').trim().toLowerCase().slice(0, 80); if (q.length < 2) return [];
  if (/^\d{8,14}$/.test(q)) return (BC.get(bcKey(q)) || []).slice(0, 10).map(({ k, ...d }) => d);
  const out = [];
  for (const d of drugs) {
    const i = d.k.indexOf(q); if (i < 0) continue;
    out.push([i === 0 ? 0 : d.k[i - 1] === ' ' || d.k[i - 1] === '|' ? 1 : 2, d]);
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, 8).map(x => { const { k, ...d } = x[1]; return d; });
}
function pairRes(A, B) {
  const ca = comps(A), cb = comps(B); if (!ca.length || !cb.length) return null;
  let best = null;
  for (const a of ca) for (const b of cb) {
    if (a === b) { if (!best || best.s < 2) best = { s: 2, dup: true, src: 'Rule' }; continue; }
    const k = [a, b].sort().join('|'), d = DD.get(k), c = CUR.get(k);
    if (!d && !c) continue;
    const r = { s: Math.max(d ? d.s : 0, c ? c.s : 0), src: d ? 'DDInter' : 'Curated (demo)', ids: d && d.ids.length ? d.ids : undefined };
    if (c) { r.w = c.w; r.ar = c.ar; }
    if (!best || r.s > best.s) best = r;
  }
  return best;
}

// ---------- http ----------
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(obj)); };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET' && u.pathname === '/api/status') return send(res, 200, { drugs: drugs.length, ddinter: DD.size, curated: CUR.size, barcodes: BC.size });
  if (req.method === 'GET' && u.pathname === '/api/drugs') return send(res, 200, { items: search(u.searchParams.get('q')) });
  if (req.method === 'POST' && u.pathname === '/api/interactions') {
    let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); });
    return req.on('end', () => {
      try {
        const meds = JSON.parse(b).meds;
        if (!Array.isArray(meds) || meds.length > 20 || meds.some(x => typeof x !== 'string' || x.length > 200)) throw 0;
        const pairs = [];
        for (let i = 0; i < meds.length; i++) for (let j = i + 1; j < meds.length; j++) pairs.push({ i, j, r: pairRes(meds[i], meds[j]) });
        send(res, 200, { pairs, ddinter: DD.size > 0 });
      } catch (e) { send(res, 400, { error: 'bad request' }); }
    });
  }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log('DrugScan AI → http://localhost:' + PORT));
loadCurated(); loadDDInter(); loadDrugs();
