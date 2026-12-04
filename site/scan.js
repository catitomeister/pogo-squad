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

// copy part of the canvas, optionally keeping only near-white pixels (as black on white) for the white CP digits
function crop(src, y0, y1, whiteOnly, x0 = 0, x1 = src.width) {
  const sw = Math.max(1, x1 - x0), sh = Math.max(1, y1 - y0);
  const k = whiteOnly ? Math.max(1, 1100 / src.width)   // small screenshots: enlarge so the CP digits are big enough to read
    : Math.min(1, 1100 / src.width);                    // very large screenshots: shrink, it's quicker and the name is big
  const W = Math.round(sw * k), h = Math.round(sh * k);
  const c = document.createElement("canvas");
  c.width = W; c.height = h;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.imageSmoothingQuality = "high";
  cx.drawImage(src, x0, y0, sw, sh, 0, 0, W, h);
  if (whiteOnly) {
    const d = cx.getImageData(0, 0, W, h), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const mx = Math.max(p[i], p[i + 1], p[i + 2]), mn = Math.min(p[i], p[i + 1], p[i + 2]);
      const v = mn > 205 && mx - mn < 30 ? 0 : 255;
      p[i] = p[i + 1] = p[i + 2] = v;
    }
    cx.putImageData(d, 0, 0);
  }
  return c;
}

// Returns {lines: [{text, h}], cp, hp} (cp / hp are null when not found)
export async function readText(canvas, barsTop) {
  const w = await worker();
  const W = canvas.width, H = canvas.height;
  // name and HP sit in the middle band above the IV bars
  const bottom = barsTop || Math.round(H * 0.75);
  const main = await w.recognize(crop(canvas, Math.min(Math.round(H * 0.2), bottom - 1), bottom, false, Math.round(W * 0.1), Math.round(W * 0.9)));
  const lines = (main.data.lines || []).map(l => ({ text: l.text.trim(), h: l.bbox.y1 - l.bbox.y0 }));
  const all = main.data.text || "";
  let hp = null;
  const hm = all.match(/(\d{1,4})\s*[\/|l]\s*(\d{1,4})\s*HP/i);
  if (hm) hp = +hm[2];
  // CP is white text over the background picture: read it from the top middle, keeping only white pixels
  const top = await w.recognize(crop(canvas, Math.round(H * 0.02), Math.round(H * 0.15), true, Math.round(W * 0.15), Math.round(W * 0.85)));
  const cp = cpFrom(top.data.words || []);
  return { lines, cp, hp };
}
// the CP number is the tallest number up there (the clock in the status bar is much smaller)
function cpFrom(words) {
  const nums = words.map(w => ({ t: w.text.replace(/[oO]/g, "0"), h: w.bbox.y1 - w.bbox.y0 }))
    .filter(w => !w.t.includes(":") && /\d{2,5}/.test(w.t)).sort((p, q) => q.h - p.h);
  if (!nums.length) return null;
  const n = +nums[0].t.match(/\d{2,5}/)[0];
  return n >= 10 ? n : null;
}
