// Read a Pokémon GO appraisal screenshot: the three IV bars (by colour), plus the name, CP and HP (by text recognition).
// Everything happens on the phone. The text-recognition tool (Tesseract) is downloaded the first time it's used;
// the screenshot itself is never sent anywhere.

const TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js";

// ---------- load the picked file into a canvas
export async function loadImage(file) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  c.getContext("2d", { willReadFrequently: true }).drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  return c;
}

// ---------- IV bars
// fill = the orange (or red, when 15) part of a bar; track = the light grey empty part
const isFill = (r, g, b) => r > 190 && r - b > 70 && r - g > 25;
const isTrack = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), av = (r + g + b) / 3; return mx - mn < 18 && av >= 200 && av <= 238; };
const isLight = (r, g, b) => (r + g + b) / 3 > 238;

// Long horizontal runs of bar colours on one row: [{x0, x1}]
function rowRuns(px, W, y, minLen, maxGap) {
  const out = [];
  let x0 = -1, last = -1, hit = 0;
  const close = () => { if (x0 >= 0 && last - x0 + 1 >= minLen && hit / (last - x0 + 1) > 0.85) out.push({ x0, x1: last }); x0 = -1; hit = 0; };
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
    if (isFill(r, g, b) || isTrack(r, g, b)) {
      if (x0 < 0) x0 = x;
      else if (x - last > maxGap) { close(); x0 = x; }
      last = x; hit++;
    }
  }
  close();
  return out;
}

// Finds the three bars. Returns {iv: [atk, def, hp], top} (top = y of the first bar) or null.
export function readBars(canvas) {
  const W = canvas.width, H = canvas.height;
  const px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const minLen = Math.round(W * 0.2), maxGap = Math.max(3, Math.round(W * 0.012)), tol = Math.max(3, Math.round(W * 0.01));
  // group rows with a run at the same place into bars
  const bars = [];
  let open = [];
  for (let y = Math.floor(H * 0.25); y < H; y++) {
    const runs = rowRuns(px, W, y, minLen, maxGap), next = [];
    for (const r of runs) {
      const b = open.find(b => Math.abs(b.x0 - r.x0) <= tol * 2 && Math.abs(b.x1 - r.x1) <= tol * 2);
      if (b) { b.y1 = y; b.x0 = Math.min(b.x0, r.x0); b.x1 = Math.max(b.x1, r.x1); b.rows.push({ y, ...r }); next.push(b); }
      else { const nb = { y0: y, y1: y, x0: r.x0, x1: r.x1, rows: [{ y, ...r }] }; bars.push(nb); next.push(nb); }
    }
    open = next;
  }
  const thin = bars.filter(b => { const h = b.y1 - b.y0 + 1; return h >= W * 0.004 && h <= W * 0.035; });
  // three bars lined up, evenly spaced: Attack, Defense, HP
  for (let i = 0; i + 2 < thin.length; i++) for (let j = i + 1; j + 1 < thin.length; j++) for (let k = j + 1; k < thin.length; k++) {
    const [a, b, c] = [thin[i], thin[j], thin[k]];
    if ([b, c].some(o => Math.abs(o.x0 - a.x0) > tol * 2 || Math.abs(o.x1 - a.x1) > tol * 2)) continue;
    const g1 = (b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2, g2 = (c.y0 + c.y1) / 2 - (b.y0 + b.y1) / 2;
    if (g1 < W * 0.03 || g1 > W * 0.25 || Math.abs(g1 - g2) > g1 * 0.2) continue;
    return { iv: [a, b, c].map(bar => barValue(px, W, bar)), top: a.y0, left: a.x0, right: a.x1 };
  }
  return null;
}

// IV of one bar, read along its middle row. The bar has 3 segments of 5 points each.
function barValue(px, W, bar) {
  const mid = bar.rows[Math.floor(bar.rows.length / 2)];
  const y = mid.y, x0 = mid.x0, x1 = mid.x1;
  const at = x => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  // segment gaps: runs of light pixels inside the bar
  const gaps = [];
  for (let x = x0; x <= x1; x++) {
    if (isLight(...at(x))) { const s = x; while (x <= x1 && isLight(...at(x))) x++; gaps.push([s, x - 1]); }
  }
  let lastFill = -1;
  for (let x = x0; x <= x1; x++) if (isFill(...at(x))) lastFill = x;
  if (lastFill < 0) return 0;
  if (gaps.length === 2) {
    const segs = [[x0, gaps[0][0] - 1], [gaps[0][1] + 1, gaps[1][0] - 1], [gaps[1][1] + 1, x1]];
    let n = segs.findIndex(([s, e]) => lastFill <= e);
    if (n < 0) n = 2;
    const [s, e] = segs[n];
    if (lastFill < s) return n * 5;                                   // fill stopped right at a gap
    return Math.min(15, n * 5 + Math.round(5 * (lastFill - s + 1) / (e - s + 1)));
  }
  return Math.min(15, Math.round(15 * (lastFill - x0 + 1) / (x1 - x0 + 1)));
}

// ---------- text: name, CP, HP
let workerP = null;
function worker() {
  if (!workerP) workerP = import(TESSERACT).then(m => (m.default || m).createWorker("eng")).catch(e => { workerP = null; throw e; });
  return workerP;
}
export const textToolLoaded = () => workerP !== null;
// start the text tool while the person is still picking a screenshot, so it's ready when they've chosen
export function warmUp() { worker().catch(() => {}); }

// copy part of the canvas at a standard size: large screenshots are shrunk (quicker), small ones enlarged (small text reads better)
function crop(src, y0, y1, x0 = 0, x1 = src.width) {
  const sw = Math.max(1, x1 - x0), sh = Math.max(1, y1 - y0), k = 1100 / src.width;
  const c = document.createElement("canvas");
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const cx = c.getContext("2d");
  cx.imageSmoothingQuality = "high";
  cx.drawImage(src, x0, y0, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// ---------- CP: thin white digits over the background picture
const isWhite = (r, g, b) => Math.min(r, g, b) > 180 && Math.max(r, g, b) - Math.min(r, g, b) < 35;
// white pixels of an area, as a 0/1 mask, scaled by k
function whiteMask(src, x0, y0, sw, sh, k) {
  const W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.imageSmoothingQuality = "high";
  cx.drawImage(src, x0, y0, sw, sh, 0, 0, W, H);
  const p = cx.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let j = 0; j < W * H; j++) m[j] = isWhite(p[j * 4], p[j * 4 + 1], p[j * 4 + 2]) ? 1 : 0;
  return { m, W, H };
}
// separate white shapes: [{x0, y0, x1, y1}]
function shapes({ m, W, H }) {
  const seen = new Uint8Array(W * H), out = [], q = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || seen[s]) continue;
    let n = 0, head = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    q[n++] = s; seen[s] = 1;
    while (head < n) {
      const j = q[head++], x = j % W, y = (j / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const o of [j - 1, j + 1, j - W, j + W]) {
        if (o < 0 || o >= W * H || seen[o] || !m[o] || (o === j - 1 && x === 0) || (o === j + 1 && x === W - 1)) continue;
        seen[o] = 1; q[n++] = o;
      }
    }
    out.push({ x0, y0, x1, y1, touches: x0 === 0 || y0 === 0 || x1 === W - 1 || y1 === H - 1 });
  }
  return out;
}
// Finds the CP digits (the tallest row of same-height white shapes at the top), then reads just those.
async function readCP(w, canvas) {
  const W = canvas.width, H = canvas.height;
  const ax = Math.round(W * 0.1), ay = Math.round(H * 0.02), aw = Math.round(W * 0.8), ah = Math.round(H * 0.14);
  const k = Math.min(1, 800 / W);
  const sh = shapes(whiteMask(canvas, ax, ay, aw, ah, k))
    .filter(b => { const h = b.y1 - b.y0 + 1, wd = b.x1 - b.x0 + 1; return !b.touches && h >= H * k * 0.015 && h <= H * k * 0.06 && wd <= h * 1.2; });
  if (!sh.length) return null;
  const top = sh.reduce((a, b) => (b.y1 - b.y0 > a.y1 - a.y0 ? b : a)), th = top.y1 - top.y0 + 1;
  const digits = sh.filter(b => b.y1 - b.y0 + 1 >= th * 0.8 && b.y0 < top.y1 && b.y1 > top.y0).sort((a, b) => a.x0 - b.x0);
  if (digits.length < 2 || digits.length > 4) return null;
  // the digits' box, back in screenshot pixels, with some margin
  const pad = th * 0.35;
  const bx = ax + (digits[0].x0 - pad) / k, by = ay + (top.y0 - pad) / k;
  const bw = (digits[digits.length - 1].x1 - digits[0].x0 + 1 + 2 * pad) / k, bh = (th + 2 * pad) / k;
  // redraw as black digits on white, about 40 px tall, strokes thickened a little (the font is very thin)
  const s2 = 40 / (th / k), mask = whiteMask(canvas, bx, by, bw, bh, s2), { W: w2, H: h2 } = mask;
  const thick = new Uint8Array(w2 * h2);
  for (let y = 1; y < h2 - 1; y++) for (let x = 1; x < w2 - 1; x++) {
    const j = y * w2 + x, m = mask.m;
    thick[j] = m[j] | m[j - 1] | m[j + 1] | m[j - w2] | m[j + w2];
  }
  const c = document.createElement("canvas");
  c.width = w2; c.height = h2;
  const cx = c.getContext("2d"), img = cx.createImageData(w2, h2);
  for (let j = 0; j < w2 * h2; j++) { const v = thick[j] ? 0 : 255; img.data[j * 4] = img.data[j * 4 + 1] = img.data[j * 4 + 2] = v; img.data[j * 4 + 3] = 255; }
  cx.putImageData(img, 0, 0);
  await w.setParameters({ tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: "7" });
  let text = "";
  try { text = ((await w.recognize(c)).data.text || "").replace(/\D/g, ""); }
  finally { await w.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: "6" }); }
  // one character per shape: anything else is a misread, and a wrong CP is worse than none
  return text.length === digits.length && +text >= 10 ? +text : null;
}

// Returns {lines: [{text, h}], cp, hp} (cp / hp are null when not found)
export async function readText(canvas, barsTop) {
  const w = await worker();
  const W = canvas.width, H = canvas.height;
  // name and HP sit in the middle band above the IV bars
  const bottom = barsTop || Math.round(H * 0.75);
  const main = await w.recognize(crop(canvas, Math.min(Math.round(H * 0.2), bottom - 1), bottom, Math.round(W * 0.1), Math.round(W * 0.9)));
  const lines = (main.data.lines || []).map(l => ({ text: l.text.trim(), h: l.bbox.y1 - l.bbox.y0 }));
  const all = main.data.text || "";
  let hp = null;
  const hm = all.match(/(\d{1,4})\s*[\/|l]\s*(\d{1,4})\s*HP/i);
  if (hm) hp = +hm[2];
  const cp = await readCP(w, canvas);
  return { lines, cp, hp };
}

// ---------- Shadow: purple flames around the Pokémon, above the white card.
// Share of strongly purple pixels in that band: shadows measured 0.8-11%, normal Pokémon 0% (Dec 2026 tests).
export function isShadow(canvas) {
  const W = 200, H = Math.round(canvas.height * W / canvas.width);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, W, H);
  const y0 = Math.round(H * 0.06), y1 = Math.round(H * 0.38);
  const px = g.getImageData(0, y0, W, y1 - y0).data;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    if (b > 140 && r > 90 && r - gg > 35 && b - r > 30 && b - gg > 90) n++;
  }
  return n / (px.length / 4) > 0.005;
}
