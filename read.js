// Reads a salary table (an annexure with current and revised salary) from a picture.
// Everything runs on this device: Tesseract OCR from lib/, loaded the first time.
'use strict';

/* ---------- From the text of the rows to salary parts (no browser needed) ---------- */

// Which part of the CTC a row is. The first rule that matches wins.
const PARTS = [
  ['skip', /employee|deduction|professional tax|income tax|\btds\b|net (salary|pay)|take ?home|in ?hand/i],
  ['ctcYear', /(cost to company|\bctc\b).*(annum|year|annual|\bp\.?\s?a\b)|(annual|yearly)\s*(ctc|cost)/i],
  ['ctcMonth', /cost to company|\bctc\b/i],
  ['gross', /gross/i],
  ['fixed', /total fixed|fixed (salary|pay)/i],
  ['retire', /total retir/i],
  ['perf', /perform|variable|incentive|\bpli\b|\bvpp\b|annual bonus/i],
  ['pf', /prov[il1]dent|\bp\.?\s?f\b|\bepf\b/i],
  ['gratuity', /gra[tv]?[ui]i?ty|gratu/i],
  ['basic', /[bh8][a@]s[il1]c|\bbasi\b/i],
  ['bonus', /bonus|ex-?\s?grat/i],
  ['other', /insurance|mediclaim|\bnps\b|pension|superannuation|\besi|welfare|meal|food|sodexo|gift/i],
  ['allow', /a[l1]{2}owance|[bh8]asket|\bhra\b|house rent|conveyance|special|flexi|\blta\b|leave travel|medical|transport|telephone|mobile|internet|uniform|city comp|\bcca\b|dearness|children|education|car |fuel|attire/i],
];
const SIDE_PARTS = ['basic', 'allow', 'bonus', 'perf', 'pf', 'gratuity', 'other'];

function partOf(label) {
  label = String(label || '').replace(/\s+/g, ' ');
  for (const [part, rule] of PARTS) if (rule.test(label)) return /^\W*total/i.test(label) && SIDE_PARTS.includes(part) ? part + 'Total' : part;
  return /^\W*total/i.test(label) ? 'total' : '';
}

// "18,620 /-", "496.092", "2,234.40", "NA" -> a number (NA = 0); null when there is no number
function numberOf(text) {
  let t = String(text || '').replace(/[₹]|rs\.?|inr/gi, '').replace(/[Oo](?=[\d,.]*\d)/g, '0').replace(/[Il|](?=[\d,.]*\d)/g, '1');
  if (/^\W*(n\s*\/?\s*a|nil|-+)\W*$/i.test(t)) return 0;
  t = t.replace(/\/-|\/|-$/g, ' ');
  const m = t.match(/\d[\d,. ]*\d|\d/);
  if (!m) return null;
  let s = m[0].replace(/ /g, '');
  const dec = s.match(/[.,](\d{1,2})$/);      // paise
  let whole = dec ? s.slice(0, -dec[0].length) : s;
  whole = whole.replace(/[.,]/g, '');
  const x = +(whole + (dec ? '.' + dec[1] : ''));
  return Number.isFinite(x) ? x : null;
}

// rows: [{ label, values: [number|null, ...] }] with the value columns in order;
// heads: the text above each value column. Returns the salary parts of each side.
function interpret(rows, heads = []) {
  const cols = Math.max(0, ...rows.map(r => r.values.length));
  // drop yearly columns when a monthly one is there too (by heading, or by being 12 times the column before)
  let keep = [...Array(cols).keys()];
  const yearly = c => /annum|year|annual|p\.?\s?a\b/i.test(heads[c] || '');
  const monthly = c => /month|p\.?\s?m\b/i.test(heads[c] || '');
  if (keep.some(monthly) && keep.some(yearly)) keep = keep.filter(c => !yearly(c));
  else if (cols >= 2) {
    const times12 = c => { let yes = 0, all = 0; for (const r of rows) { const a = r.values[c - 1], b = r.values[c]; if (a > 0 && b > 0) { all++; if (Math.abs(b / a - 12) < 0.3) yes++; } } return all >= 2 && yes / all > 0.6; };
    keep = keep.filter(c => !(c > 0 && times12(c)));
  }
  // current on the left unless the headings say otherwise
  const isNew = c => /revis|new|propos|increment|after|offer/i.test(heads[c] || '');
  const isOld = c => /current|existing|present|old|before|last/i.test(heads[c] || '');
  if (keep.length > 2) {
    const a = keep.find(isOld), b = keep.find(isNew);
    keep = a !== undefined && b !== undefined ? [a, b] : keep.slice(-2);
  }
  if (keep.length === 2 && isNew(keep[0]) && isOld(keep[1])) keep.reverse();

  const allText = heads.join(' ') + ' ' + rows.map(r => r.label).join(' ');
  const period = /per\s*(annum|year)|yearly|annual\b/i.test(heads.join(' ')) && !/month/i.test(heads.join(' ')) ? 'year' : 'month';
  const sides = keep.map(c => {
    const side = { parts: Object.fromEntries(SIDE_PARTS.map(p => [p, 0])), totals: {}, found: 0 };
    const totalOf = {};
    for (const r of rows) {
      const x = r.values[c];
      if (x === null || x === undefined) continue;
      const p = partOf(r.label);
      if (!p || p === 'skip' || p === 'total') continue;
      if (SIDE_PARTS.includes(p)) { side.parts[p] += x; side.found++; }
      else if (p.endsWith('Total')) totalOf[p.slice(0, -5)] = x;
      else side.totals[p] = x;
    }
    // a "Total allowances" row beats adding the lines up (which may include the total's own lines)
    for (const [p, x] of Object.entries(totalOf)) side.parts[p] = x;
    return side;
  }).filter(s => s.found || Object.keys(s.totals).length);
  return { sides, period, mentionsYear: /annum|year/i.test(allText) };
}

if (typeof module !== 'undefined') module.exports = { partOf, numberOf, interpret };

/* ---------- The picture: clean it, find the table, read each cell ---------- */

if (typeof document !== 'undefined') window.readSalary = (() => {
  const LIB = new URL('lib/', document.currentScript.src).href;
  let worker = null, tell = () => {};

  const getWorker = () => worker || (worker = new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = LIB + 'tesseract.min.js';
    s.onload = ok; s.onerror = () => fail(new Error('The reader could not be loaded. Check the internet and try again.'));
    document.head.append(s);
  }).then(() => {
    // WebAssembly SIMD makes it faster; old phones get the plain build
    const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    return Tesseract.createWorker('eng', 1, {
      workerPath: LIB + 'worker.min.js', corePath: LIB + `tesseract-core-${simd ? 'simd-' : ''}lstm.wasm.js`, langPath: LIB.replace(/\/$/, ''),
      logger: m => { if (/loading|initializ/.test(m.status)) tell({ step: 'load', progress: m.progress }); },
    });
  }).catch(e => { worker = null; throw e; }));

  // how much a photo is tilted: the angle (radians) at which the rows of ink line up best
  function tiltOf(grey, W, H) {
    const k = Math.max(1, Math.ceil(W / 700)), w = Math.floor(W / k), h = Math.floor(H / k);
    let sum = 0; for (let i = 0; i < W * H; i += 7) sum += grey[i];
    const cut = sum / Math.ceil(W * H / 7) * 0.7, xs = [], ys = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grey[y * k * W + x * k] < cut) { xs.push(x); ys.push(y); }
    if (xs.length < 200) return 0;
    const score = t => {
      const pad = Math.ceil(w * Math.abs(t)) + 1, rows = new Float64Array(h + 2 * pad);
      for (let i = 0; i < xs.length; i++) rows[Math.round(ys[i] - xs[i] * t) + pad]++;
      let s = 0; for (let i = 1; i < rows.length; i++) s += (rows[i] - rows[i - 1]) ** 2;
      return s;
    };
    let best = 0, top = score(0);
    for (let d = -6; d <= 6; d += 0.25) { const t = Math.tan(d * Math.PI / 180), x = score(t); if (x > top) { top = x; best = d; } }
    for (let d = best - 0.25; d <= best + 0.25; d += 0.05) { const t = Math.tan(d * Math.PI / 180), x = score(t); if (x > top) { top = x; best = d; } }
    return best * Math.PI / 180;
  }

  // the picture as grey values, wide enough for the reader, straightened, dark text on light
  async function greyOf(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(3, Math.max(1, 1400 / bmp.width), 3000 / Math.max(bmp.width, bmp.height));
    const W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale);
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, W, H);
    const greyAt = () => { const p = g.getImageData(0, 0, W, H).data, out = new Float32Array(W * H); for (let i = 0; i < W * H; i++) out[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2]; return out; };
    const tilt = tiltOf(greyAt(), W, H);
    if (Math.abs(tilt) > 0.2 * Math.PI / 180) {
      // a photo held a little crooked: turn it back, with white in the corners
      g.save(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.translate(W / 2, H / 2); g.rotate(-tilt); g.drawImage(bmp, -W / 2, -H / 2, W, H); g.restore();
    }
    bmp.close?.();
    const p = g.getImageData(0, 0, W, H).data, grey = new Float32Array(W * H);
    let sum = 0;
    for (let i = 0; i < W * H; i++) sum += grey[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
    if (sum / (W * H) < 110) for (let i = 0; i < W * H; i++) grey[i] = 255 - grey[i];   // a dark-mode screenshot
    return { W, H, grey };
  }

  // dark pixels against the local light (works on photos with uneven light too)
  function inkOf({ W, H, grey }) {
    const S = new Float64Array((W + 1) * (H + 1)), ink = new Uint8Array(W * H), r = Math.max(8, W >> 5);
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += grey[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      const mean = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      ink[y * W + x] = grey[y * W + x] < Math.min(mean * 0.82, 200);
    }
    return ink;
  }

  // runs of positions next to each other become one line: [{ from, to }]
  const group = list => list.reduce((out, i) => { const l = out[out.length - 1]; if (l && i - l.to <= 2) l.to = i; else out.push({ from: i, to: i }); return out; }, []);

  function gridOf(W, H, ink) {
    const hy = [];
    let left = W, right = 0;
    for (let y = 0; y < H; y++) {
      let run = 0, best = 0, end = 0;
      for (let x = 0; x <= W; x++) { if (x < W && ink[y * W + x]) run++; else { if (run > best) { best = run; end = x; } run = 0; } }
      if (best >= W * 0.3) { hy.push(y); left = Math.min(left, end - best); right = Math.max(right, end); }
    }
    const hLines = group(hy);
    if (hLines.length < 3) return null;
    const gaps = hLines.slice(1).map((l, i) => l.from - hLines[i].to).filter(g => g > 6).sort((a, b) => a - b);
    const rowH = gaps[gaps.length >> 1] || 30;
    const vx = [];
    for (let x = left; x < right; x++) {
      let run = 0, best = 0;
      for (let y = 0; y <= H; y++) { if (y < H && ink[y * W + x]) run++; else { best = Math.max(best, run); run = 0; } }
      if (best >= rowH * 2.2) vx.push(x);
    }
    const vLines = group(vx);
    if (!vLines.length) return null;
    const rows = [];
    for (let i = 0; i + 1 < hLines.length; i++) {
      const top = hLines[i].to + 1, bottom = hLines[i + 1].from - 1;
      if (bottom - top < 8) continue;
      // the column lines that cross this row (merged header cells have fewer)
      const cross = vLines.filter(l => { let n = 0; for (let y = top; y <= bottom; y++) for (let x = l.from; x <= l.to; x++) if (ink[y * W + x]) { n++; break; } return n >= (bottom - top + 1) * 0.8; });
      const edges = [{ from: left - 1, to: left - 1 }, ...cross.filter(l => l.from > left + 4 && l.to < right - 4), { from: right + 1, to: right + 1 }];
      const cells = [];
      for (let j = 0; j + 1 < edges.length; j++) cells.push({ x0: edges[j].to + 1, x1: edges[j + 1].from - 1, y0: top, y1: bottom });
      rows.push(cells);
    }
    return rows.filter(r => r.length);
  }

  // one cell, cut out: its own light and dark stretched to white and black, leftovers of the table
  // lines at its edges taken away, a little bigger, with a white margin
  function cut({ W, grey }, ink, c) {
    const pad = Math.max(3, Math.round(W / 500)), x0 = c.x0 + pad, x1 = c.x1 - pad, y0 = c.y0 + pad, y1 = c.y1 - pad;
    if (x1 - x0 < 6 || y1 - y0 < 6) return null;
    let n = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) n += ink[y * W + x];
    if (n < 12) return null;                         // an empty cell
    const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = grey[(y0 + y) * W + x0 + x];
    const sorted = Float32Array.from(px).sort(), lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.6)];
    const span = Math.max(30, hi - lo);
    for (let i = 0; i < px.length; i++) px[i] = Math.max(0, Math.min(255, (px[i] - lo) / span * 255));
    const dark = (x, y) => px[y * w + x] < 128;
    for (let x = 0; x < w; x++) if (x < w * 0.12 || x >= w * 0.88) { let d = 0; for (let y = 0; y < h; y++) d += dark(x, y); if (d > h * 0.85) for (let y = 0; y < h; y++) px[y * w + x] = 255; }
    for (let y = 0; y < h; y++) if (y < h * 0.2 || y >= h * 0.8) { let d = 0; for (let x = 0; x < w; x++) d += dark(x, y); if (d > w * 0.85) for (let x = 0; x < w; x++) px[y * w + x] = 255; }
    const k = h < 48 ? 2 : 1, m = 16;
    const src = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const sg = src.getContext('2d'), img = sg.createImageData(w, h);
    for (let i = 0; i < px.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = px[i]; img.data[i * 4 + 3] = 255; }
    sg.putImageData(img, 0, 0);
    const out = Object.assign(document.createElement('canvas'), { width: w * k + 2 * m, height: h * k + 2 * m });
    const og = out.getContext('2d');
    og.fillStyle = '#fff'; og.fillRect(0, 0, out.width, out.height);
    og.imageSmoothingQuality = 'high'; og.drawImage(src, m, m, w * k, h * k);
    return out;
  }

  const textOf = async (w, canvas) => canvas ? (await w.recognize(canvas)).data.text.replace(/\s+/g, ' ').trim() : '';

  // a table with lines: read the cells one by one
  async function readGrid(w, pic, ink, grid) {
    const labels = [];
    await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
    for (let i = 0; i < grid.length; i++) { tell({ step: 'read', done: i, total: grid.length * 2 }); labels.push(await textOf(w, cut(pic, ink, grid[i][0]))); }
    // rows before the first salary part hold the headings
    const first = labels.findIndex(l => { const p = partOf(l); return p && p !== 'skip' && p !== 'total'; });
    const cols = Math.max(...grid.map(r => r.length)) - 1;
    const heads = Array(cols).fill('');
    for (let i = 0; i < Math.max(0, first); i++) {
      const r = grid[i], k = r.length - 1;
      for (let j = 1; j <= k; j++) { const t = await textOf(w, cut(pic, ink, r[j])); const c = cols - k + j - 1; if (c >= 0) heads[c] = (heads[c] + ' ' + t).trim(); }
    }
    await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789,./-NAna' });
    const rows = [];
    for (let i = Math.max(0, first); i < grid.length; i++) {
      tell({ step: 'read', done: grid.length + i, total: grid.length * 2 });
      const r = grid[i], k = r.length - 1, values = Array(cols).fill(null);
      for (let j = 1; j <= k; j++) values[cols - k + j - 1] = numberOf(await textOf(w, cut(pic, ink, r[j])));
      rows.push({ label: labels[i], values });
    }
    await w.setParameters({ tessedit_char_whitelist: '' });
    return { rows, heads };
  }

  // no table lines: read the whole picture and place the numbers by where they stand
  async function readPage(w, pic) {
    const { W, H, grey } = pic;
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d'), img = g.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = grey[i]; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    tell({ step: 'read', done: 0, total: 1 });
    await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
    const { data } = await w.recognize(c, {}, { blocks: true });
    const lines = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) lines.push(l.words);
    const isNum = t => /\d/.test(t) && numberOf(t) !== null || /^(n\/?a|nil)$/i.test(t);
    const found = lines.map(words => {
      const first = words.findIndex(x => isNum(x.text) && !/^\(?\d{1,2}\)?$/.test(x.text));
      if (first < 1) return null;
      const label = words.slice(0, first).map(x => x.text).join(' ');
      const nums = words.slice(first).filter(x => isNum(x.text)).map(x => ({ x: (x.bbox.x0 + x.bbox.x1) / 2, v: numberOf(x.text) }));
      return { label, nums };
    }).filter(Boolean);
    // column places: from the rows with the most numbers
    const most = Math.max(0, ...found.map(f => f.nums.length));
    const centres = [];
    for (let j = 0; j < most; j++) { const xs = found.filter(f => f.nums.length === most).map(f => f.nums[j].x).sort((a, b) => a - b); centres.push(xs[xs.length >> 1]); }
    const rows = found.map(f => {
      const values = Array(most).fill(null);
      for (const n of f.nums) { let best = 0; centres.forEach((x, j) => { if (Math.abs(x - n.x) < Math.abs(centres[best] - n.x)) best = j; }); values[best] = n.v; }
      return { label: f.label, values };
    });
    const heads = centres.map(x => lines.filter(ws => !ws.some(w => isNum(w.text))).map(ws => ws.filter(w => Math.abs((w.bbox.x0 + w.bbox.x1) / 2 - x) < W * 0.12).map(w => w.text).join(' ')).join(' '));
    return { rows, heads };
  }

  return async (file, onProgress) => {
    tell = onProgress || (() => {});
    const pic = await greyOf(file);
    const w = await getWorker();
    const ink = inkOf(pic), grid = gridOf(pic.W, pic.H, ink);
    let got = grid && grid.length >= 3 ? await readGrid(w, pic, ink, grid) : null;
    if (!got || !interpret(got.rows, got.heads).sides.length) got = await readPage(w, pic);
    return interpret(got.rows, got.heads);
  };
})();
