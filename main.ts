// Brewed to Perfection: a sleepy owl barista's first crooked-heart latte.
// A self-contained procedural illustration: a tiny supersampling rasteriser
// (polygons, ellipses, bezier shapes, round-capped strokes) drawn with node
// stdlib only, encoded as a 1024x1024 PNG. No network, no dependencies,
// fully deterministic.
import { mkdirSync, writeFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 2; // supersample factor for antialiasing
const SW = W * SS;
const SH = H * SS;
const buf = new Float32Array(SW * SH * 3);

type Pt = [number, number];
type Col = [number, number, number];

function hex(h: string): Col {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function mix(a: Col, b: Col, t: number): Col {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// deterministic rng for speckles / beans
let seed = 20261217;
function rnd(): number {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function blendPx(sx: number, sy: number, c: Col, a: number): void {
  if (sx < 0 || sy < 0 || sx >= SW || sy >= SH || a <= 0) return;
  const i = (sy * SW + sx) * 3;
  const ia = 1 - a;
  buf[i] = buf[i] * ia + c[0] * a;
  buf[i + 1] = buf[i + 1] * ia + c[1] * a;
  buf[i + 2] = buf[i + 2] * ia + c[2] * a;
}

function fillRect(x: number, y: number, w: number, h: number, c: Col, a = 1): void {
  const x0 = Math.max(0, Math.floor(x * SS)), x1 = Math.min(SW, Math.ceil((x + w) * SS));
  const y0 = Math.max(0, Math.floor(y * SS)), y1 = Math.min(SH, Math.ceil((y + h) * SS));
  for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) blendPx(sx, sy, c, a);
}

function vGrad(x: number, y: number, w: number, h: number, top: Col, bot: Col): void {
  const x0 = Math.max(0, Math.floor(x * SS)), x1 = Math.min(SW, Math.ceil((x + w) * SS));
  const y0 = Math.max(0, Math.floor(y * SS)), y1 = Math.min(SH, Math.ceil((y + h) * SS));
  for (let sy = y0; sy < y1; sy++) {
    const c = mix(top, bot, (sy / SS - y) / h);
    for (let sx = x0; sx < x1; sx++) blendPx(sx, sy, c, 1);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: Col, a = 1, rot = 0): void {
  const R = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor((cx - R) * SS)), x1 = Math.min(SW, Math.ceil((cx + R) * SS));
  const y0 = Math.max(0, Math.floor((cy - R) * SS)), y1 = Math.min(SH, Math.ceil((cy + R) * SS));
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  for (let sy = y0; sy < y1; sy++) {
    const dy = (sy + 0.5) / SS - cy;
    for (let sx = x0; sx < x1; sx++) {
      const dx = (sx + 0.5) / SS - cx;
      const u = (dx * cos - dy * sin) / rx;
      const v = (dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) blendPx(sx, sy, c, a);
    }
  }
}

function fillPoly(pts: Pt[], c: Col, a = 1): void {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
  }
  const x0 = Math.max(0, Math.floor(minX * SS)), x1 = Math.min(SW, Math.ceil(maxX * SS));
  const y0 = Math.max(0, Math.floor(minY * SS)), y1 = Math.min(SH, Math.ceil(maxY * SS));
  const n = pts.length;
  for (let sy = y0; sy < y1; sy++) {
    const py = (sy + 0.5) / SS;
    // scanline crossings
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > py) !== (yj > py)) xs.push(xi + ((py - yi) / (yj - yi)) * (xj - xi));
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const sx0 = Math.max(x0, Math.ceil(xs[k] * SS - 0.5));
      const sx1 = Math.min(x1, Math.ceil(xs[k + 1] * SS - 0.5));
      for (let sx = sx0; sx < sx1; sx++) blendPx(sx, sy, c, a);
    }
  }
}

function quad(p0: Pt, p1: Pt, p2: Pt, n = 24): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
              u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return out;
}
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 32): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}
function join(...segs: Pt[][]): Pt[] {
  const out: Pt[] = [];
  for (const s of segs) for (const p of s) out.push(p);
  return out;
}

// round-capped stroke through a polyline
function stroke(pts: Pt[], w: number, c: Col, a = 1, closed = false): void {
  const r = w / 2;
  const list = closed ? [...pts, pts[0]] : pts;
  for (let i = 0; i + 1 < list.length; i++) {
    const [ax, ay] = list[i], [bx, by] = list[i + 1];
    const d = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(d / (r * 0.55)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      fillEllipse(ax + (bx - ax) * t, ay + (by - ay) * t, r, r, c, a);
    }
  }
}
function arcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 40): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
  }
  return out;
}
function shape(pts: Pt[], c: Col, outline: Col | null, ow = 5, a = 1): void {
  fillPoly(pts, c, a);
  if (outline) stroke(pts, ow, outline, 0.5, true);
}

// a deliberately lopsided heart: one fat lobe, one shy lobe, sheared tail
function crookedHeart(cx: number, cy: number, s: number, rot: number, squashY = 1, scaleX = 1): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 90; i++) {
    const t = (i / 90) * Math.PI * 2;
    let x = 16 * Math.pow(Math.sin(t), 3);
    let y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    x = x < 0 ? x * 1.38 : x * 0.6;          // fat left lobe, tiny right lobe
    y = y > 0 ? y * (x < 0 ? 1.12 : 0.72) : y; // right lobe sits lower
    x += -y * 0.22;                            // shear: tail curls sideways
    const px = x * s * scaleX, py = -y * s * squashY;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    pts.push([cx + px * cos - py * sin, cy + px * sin + py * cos]);
  }
  return pts;
}

// tiny stroke font for the chalkboard (5x7 grid, segment polylines)
const GLYPH: Record<string, Pt[][]> = {
  "1": [[[2, 1], [3.4, 0], [3.4, 7]], [[1.6, 7], [5, 7]]],
  S: [[[4.6, 1], [2.6, 0], [0.8, 1.2], [0.9, 3], [2.6, 3.7], [4.4, 4.3], [4.5, 6], [2.7, 7], [0.7, 6]]],
  T: [[[0.4, 0], [4.6, 0]], [[2.5, 0], [2.5, 7]]],
  L: [[[1, 0], [1, 7], [4.6, 7]]],
  A: [[[0.4, 7], [2.5, 0], [4.6, 7]], [[1.4, 4.6], [3.6, 4.6]]],
  E: [[[4.6, 0], [1, 0], [1, 7], [4.6, 7]], [[1, 3.5], [3.9, 3.5]]],
  "!": [[[2.5, 0], [2.5, 4.8]], [[2.5, 6.6], [2.5, 7]]],
  " ": [],
};
function chalkText(text: string, x: number, y: number, size: number, c: Col): void {
  let cx = x;
  for (const ch of text) {
    const g = GLYPH[ch] ?? [];
    for (const seg of g) {
      stroke(seg.map((p): Pt => [cx + p[0] * size, y + p[1] * size]), size * 0.85, c, 0.92);
    }
    cx += size * 6.2;
  }
}

// ---------- palette ----------
const INK = hex("#54341f");
const WALL_T = hex("#f7dcba"), WALL_B = hex("#edb98a");
const WOOD = hex("#9a6238"), WOOD_D = hex("#7a4a28"), WOOD_L = hex("#c08a52");
const OWL = hex("#96603a"), OWL_D = hex("#74451f"), OWL_L = hex("#b57e4e");
const CREAM = hex("#fff1d6"), FACE = hex("#ffe9c4");
const APRON = hex("#5f8f7b"), APRON_D = hex("#47705e");
const MUG = hex("#c8553d"), MUG_D = hex("#a03e2a");
const COFFEE = hex("#6b3d20"), FOAM = hex("#fff3dc");
const STEEL = hex("#cfd6da"), STEEL_D = hex("#93a1a8");

// ---------- background: dawn café ----------
vGrad(0, 0, W, H, WALL_T, WALL_B);
// soft dawn glow from the window side
for (let i = 10; i >= 1; i--) fillEllipse(210, 300, i * 52, i * 44, hex("#ffedb8"), 0.05);
// wall speckle
for (let i = 0; i < 260; i++) {
  fillEllipse(rnd() * W, rnd() * 760, 2 + rnd() * 3, 1.5 + rnd() * 2, hex("#d99a63"), 0.16);
}

// arched window, left, sunrise outside
const winArch = join(
  [[78, 540], [78, 250]],
  arcPts(205, 250, 127, 150, Math.PI, 0),
  [[332, 540]],
);
shape(winArch, hex("#ffe3a1"), INK, 7);
fillEllipse(205, 330, 62, 62, hex("#ffb84d"));            // rising sun
fillEllipse(205, 330, 46, 46, hex("#ffd97a"));
fillPoly(join(quad([78, 470], [170, 410], [250, 462]), quad([250, 462], [300, 432], [332, 452]), [[332, 540], [78, 540]]), hex("#a8b87a"));
fillPoly(join(quad([78, 505], [190, 458], [332, 500]), [[332, 540], [78, 540]]), hex("#7d9a5c"));
// window muntins
stroke([[205, 108], [205, 540]], 9, WOOD_D, 0.9);
stroke([[80, 330], [330, 330]], 9, WOOD_D, 0.9);
stroke(winArch, 10, WOOD_D, 0.95, true);
// curtains: soft side drapes with a proper top edge, tied back at the sill
shape(join([[70, 176], [124, 196]],
           cubic([124, 196], [106, 320], [108, 420], [126, 470]),
           quad([126, 470], [104, 518], [78, 540]), [[70, 540]]), hex("#b5563c"), INK, 4);
stroke(quad([94, 214], [104, 330], [112, 452]), 5, hex("#8f3d28"), 0.7);
// little plant on the sill
fillRect(64, 536, 282, 16, WOOD_D);
shape([[150, 536], [196, 536], [188, 500], [158, 500]], hex("#c8553d"), INK, 4);
for (const [lx, ly, lr] of [[158, 486, -0.7], [176, 472, 0], [194, 486, 0.7], [166, 478, -0.35], [188, 478, 0.35]] as const) {
  fillEllipse(lx, ly, 10, 24, hex("#5f8f5a"), 1, lr);
}

// bunting across the top
stroke(quad([330, 26], [560, 96], [800, 30]), 4, INK, 0.55);
const flagCols = ["#c8553d", "#e9a13b", "#5f8f7b", "#7a9cc4", "#c8553d", "#e9a13b", "#5f8f7b"];
for (let i = 0; i < 7; i++) {
  const t = 0.08 + i * 0.14;
  const bx = (1 - t) * (1 - t) * 330 + 2 * (1 - t) * t * 560 + t * t * 800;
  const by = (1 - t) * (1 - t) * 26 + 2 * (1 - t) * t * 96 + t * t * 30;
  shape([[bx - 24, by], [bx + 24, by - 4], [bx + 2, by + 46]], hex(flagCols[i]), INK, 3.5);
}

// hanging lamps
for (const lx of [452, 668]) {
  stroke([[lx, 0], [lx, 92]], 5, INK, 0.8);
  for (let i = 6; i >= 1; i--) fillEllipse(lx, 150, i * 26, i * 20, hex("#ffe9b0"), 0.06);
  shape(join(quad([lx - 54, 144], [lx - 30, 84], [lx, 80]),
             quad([lx, 80], [lx + 30, 84], [lx + 54, 144]), [[lx - 54, 144]]), hex("#47705e"), INK, 4);
  fillEllipse(lx, 152, 16, 14, hex("#ffd97a"));
}

// chalk menu board, right
shape([[742, 92], [968, 92], [968, 348], [742, 348]], hex("#33524a"), WOOD_D, 12);
chalkText("1ST", 804, 118, 6.8, CREAM);
chalkText("LATTE!", 754, 198, 5.6, hex("#ffd97a"));
stroke(quad([772, 272], [855, 262], [938, 272]), 4, CREAM, 0.6);
stroke(quad([792, 300], [855, 292], [918, 300]), 4, CREAM, 0.45);
fillPoly(crookedHeart(855, 322, 1.05, 0.3), hex("#ffb3a0"), 0.9);

// shelf with jars under the board
fillRect(736, 428, 238, 14, WOOD_D);
const jarCols = ["#e9a13b", "#7a9cc4", "#c8553d"];
for (let i = 0; i < 3; i++) {
  const jx = 758 + i * 74;
  shape([[jx, 428], [jx, 372], [jx + 52, 372], [jx + 52, 428]], hex(jarCols[i]), INK, 4);
  fillRect(jx - 3, 356, 58, 16, WOOD);
  fillEllipse(jx + 26, 402, 15, 11, CREAM, 0.85);
}

// wall clock, still early (hands near six: dawn shift)
fillEllipse(668, 330, 42, 42, CREAM);
stroke(arcPts(668, 330, 42, 42, 0, Math.PI * 2), 8, WOOD_D, 0.95, true);
stroke([[668, 330], [668, 358]], 6, INK, 0.9);
stroke([[668, 330], [688, 318]], 6, INK, 0.9);
fillEllipse(668, 330, 6, 6, MUG);

// ---------- the owl ----------
const OX = 408; // owl centre x
// tail feathers peeking left
for (let i = 0; i < 3; i++) {
  shape(join(quad([OX - 150, 700 + i * 26], [OX - 238, 720 + i * 30], [OX - 252, 768 + i * 26]),
             quad([OX - 252, 768 + i * 26], [OX - 190, 766 + i * 24], [OX - 138, 742 + i * 22])),
        i % 2 ? OWL_D : OWL, INK, 4);
}
// body
fillEllipse(OX, 575, 205, 245, OWL);
stroke(arcPts(OX, 575, 205, 245, 0, Math.PI * 2), 6, INK, 0.45, true);
// ruffled ear tufts: one soft horn-like point each side, bed-head ruffled
for (const s of [-1, 1]) {
  const bx = OX + s * 122;
  shape(join(
    quad([bx - s * 64, 356], [bx - s * 30, 286], [bx + s * 26, 252]),   // up to the point
    quad([bx + s * 26, 252], [bx + s * 44, 306], [bx + s * 76, 348]),   // outer edge down
    quad([bx + s * 76, 348], [bx, 392], [bx - s * 64, 356]),
  ), OWL, INK, 5);
  stroke(quad([bx - s * 34, 344], [bx - s * 8, 300], [bx + s * 18, 282]), 5, OWL_D, 0.7);
  stroke(quad([bx + s * 6, 352], [bx + s * 30, 316], [bx + s * 52, 338]), 5, OWL_D, 0.7);
}
// stray head feathers sticking up
stroke(quad([OX - 30, 300], [OX - 52, 238], [OX - 18, 212]), 9, OWL_D, 0.95);
stroke(quad([OX + 26, 298], [OX + 44, 232], [OX + 84, 224]), 9, OWL_D, 0.95);
// face disc
fillEllipse(OX, 448, 168, 152, FACE);
stroke(arcPts(OX, 448, 168, 152, 0, Math.PI * 2), 5, hex("#d9a05f"), 0.7, true);
// brow ruffles above eyes
stroke(arcPts(OX - 78, 402, 58, 34, Math.PI * 1.08, Math.PI * 1.92), 10, OWL_L, 0.9);
stroke(arcPts(OX + 78, 402, 58, 34, Math.PI * 1.08, Math.PI * 1.92), 10, OWL_L, 0.9);

// eyes: left half-shut and droopy, right wide, glancing down at the mug
for (const s of [-1, 1]) {
  const ex = OX + s * 78, ey = 448;
  fillEllipse(ex, ey, 52, 56, hex("#ffffff"));
  fillEllipse(ex, ey + 4, 40, 44, hex("#e9a13b"));       // amber iris
  fillEllipse(ex + (s > 0 ? 13 : 4), ey + (s > 0 ? 16 : 8), 21, 24, hex("#2b1a10"));
  fillEllipse(ex + (s > 0 ? 20 : 11), ey + (s > 0 ? 6 : -2), 7, 7, hex("#ffffff"));
  stroke(arcPts(ex, ey, 52, 56, 0, Math.PI * 2), 5, INK, 0.55, true);
}
// droopy lid over the left eye (the sleepy one) with lashes
fillPoly(join(arcPts(OX - 78, 448, 54, 58, Math.PI, Math.PI * 2),
              quad([OX - 24, 448], [OX - 78, 486], [OX - 132, 448])), OWL_L);
stroke(quad([OX - 132, 448], [OX - 78, 490], [OX - 24, 448]), 8, INK, 0.85);
for (let i = 0; i < 3; i++) {
  const lx = OX - 112 + i * 34;
  stroke([[lx, 472 - Math.abs(i - 1) * -6], [lx - 6, 492]], 6, INK, 0.85);
}
// heavy lid line on the right eye too, just less
stroke(arcPts(OX + 78, 440, 54, 50, Math.PI * 1.12, Math.PI * 1.88), 9, OWL_L, 0.95);

// beak: tiny, slightly open with concentration
shape([[OX - 26, 502], [OX + 26, 502], [OX, 540]], hex("#e07b39"), INK, 4);
stroke([[OX - 14, 518], [OX + 14, 518]], 4, hex("#a34d1c"), 0.8);
// blush
fillEllipse(OX - 128, 512, 30, 17, hex("#f2a18a"), 0.75);
fillEllipse(OX + 128, 512, 30, 17, hex("#f2a18a"), 0.75);
// sleepy Zzz drifting up-left
function zed(x: number, y: number, s: number, a: number): void {
  stroke([[x, y], [x + s, y], [x, y + s * 1.15], [x + s, y + s * 1.15]], s * 0.22, hex("#7a9cc4"), a);
}
zed(196, 238, 30, 0.55); zed(158, 180, 42, 0.75); zed(104, 104, 56, 0.95);

// belly + apron
fillEllipse(OX, 700, 138, 150, CREAM);
for (let r = 0; r < 3; r++) {
  for (let i = 0; i < 4; i++) {
    stroke(arcPts(OX - 84 + i * 56, 640 + r * 52, 26, 18, Math.PI * 0.15, Math.PI * 0.85), 5, hex("#e3bd8a"), 0.8);
  }
}
const apron = join(
  quad([OX - 84, 592], [OX, 574], [OX + 84, 592]),       // narrow bib top
  quad([OX + 84, 592], [OX + 132, 700], [OX + 130, 822]),
  [[OX - 130, 822]],
  quad([OX - 130, 822], [OX - 132, 700], [OX - 84, 592]),
);
shape(apron, APRON, INK, 5);
// stitched bib trim + corner buttons (neck loop hides behind the head ruff)
stroke(quad([OX - 76, 606], [OX, 588], [OX + 76, 606]), 5, CREAM, 0.75);
fillEllipse(OX - 72, 612, 8, 8, hex("#e9a13b"));
fillEllipse(OX + 72, 612, 8, 8, hex("#e9a13b"));
stroke([[OX - 124, 676], [OX + 124, 676]], 10, APRON_D, 0.9);
shape([[OX - 124, 676], [OX - 162, 652], [OX - 158, 692]], APRON_D, INK, 3.5);
shape([[OX - 124, 676], [OX - 150, 706], [OX - 118, 700]], APRON_D, INK, 3.5);
// stitched pocket with a tiny crooked heart patch
shape([[OX - 62, 706], [OX + 62, 706], [OX + 54, 792], [OX - 54, 792]], APRON_D, INK, 4);
for (let i = 0; i < 6; i++) fillRect(OX - 52 + i * 19, 716, 10, 4, CREAM);
fillPoly(crookedHeart(OX, 756, 1.7, 0.38), hex("#ffb3a0"));
// a pencil tucked in the pocket
stroke([[OX + 38, 712], [OX + 58, 664]], 9, hex("#e9a13b"), 1);
shape([[OX + 50, 668], [OX + 66, 660], [OX + 60, 646]], CREAM, INK, 3);

// left wing resting, a bit limp with sleepiness
shape(join(cubic([OX - 178, 560], [OX - 252, 640], [OX - 238, 756], [OX - 168, 806]),
           cubic([OX - 168, 806], [OX - 128, 742], [OX - 128, 636], [OX - 140, 572])),
      OWL_D, INK, 5);
for (let i = 0; i < 3; i++) {
  stroke(quad([OX - 196 + i * 8, 660 + i * 34], [OX - 178 + i * 8, 700 + i * 34], [OX - 186 + i * 8, 736 + i * 30]), 5, OWL_L, 0.8);
}

// ---------- counter ----------
vGrad(0, 792, W, H - 792, WOOD_L, WOOD);
fillRect(0, 792, W, 12, WOOD_D);
for (let i = 0; i < 5; i++) {
  stroke([[0, 850 + i * 42], [W, 838 + i * 42]], 4, WOOD_D, 0.35);
}
for (let i = 0; i < 90; i++) {
  const gx = rnd() * W, gy = 812 + rnd() * 200;
  stroke([[gx, gy], [gx + 26 + rnd() * 60, gy + (rnd() - 0.5) * 6]], 3, WOOD_D, 0.22);
}
// soft shadow pool where the mug will sit
fillEllipse(788, 928, 228, 40, hex("#5e3a1e"), 0.35);
fillEllipse(408, 812, 250, 30, hex("#5e3a1e"), 0.28);

// croissant plate, left foreground
fillEllipse(168, 902, 118, 30, CREAM);
stroke(arcPts(168, 902, 118, 30, 0, Math.PI * 2), 5, hex("#d9a05f"), 0.8, true);
for (let i = 0; i < 5; i++) {
  const t = i / 4, cxp = 104 + t * 128, cyp = 884 - Math.sin(t * Math.PI) * 26;
  fillEllipse(cxp, cyp, 30 - Math.abs(t - 0.5) * 22, 24 - Math.abs(t - 0.5) * 10, i % 2 ? hex("#d98e45") : hex("#e8a856"), 1, (t - 0.5) * 0.9);
}
stroke(arcPts(168, 872, 66, 30, Math.PI * 1.1, Math.PI * 1.9), 5, hex("#b5712f"), 0.7);

// scattered coffee beans
function bean(x: number, y: number, rot: number, s = 1): void {
  fillEllipse(x, y, 15 * s, 10.5 * s, hex("#5e3a1e"), 1, rot);
  const dx = Math.cos(rot) * 12 * s, dy = Math.sin(rot) * 12 * s;
  stroke(quad([x - dx, y - dy], [x, y + 3 * s], [x + dx, y + dy]), 3.5 * s, hex("#33200f"), 0.9);
}
bean(560, 918, 0.5); bean(604, 946, -0.4); bean(528, 956, 1.1); bean(952, 956, 0.3); bean(918, 922, -0.9, 0.85);

// ---------- right wing + milk pitcher, mid-pour ----------
// wing reaching out, tip feathers wrapped around the pitcher handle
shape(join(cubic([OX + 148, 574], [OX + 252, 544], [OX + 292, 584], [OX + 284, 640]),
           cubic([OX + 284, 640], [OX + 224, 672], [OX + 172, 662], [OX + 138, 634])),
      OWL_D, INK, 5);
stroke(quad([OX + 196, 592], [OX + 238, 600], [OX + 262, 626]), 5, OWL_L, 0.8);
// pitcher body, tilted toward the mug, big enough to read at thumbnail size
const pitcher = join(
  quad([650, 526], [722, 494], [770, 538]),        // rim, tipped down-right
  quad([770, 538], [762, 648], [714, 682]),
  quad([714, 682], [668, 692], [642, 656]),
  quad([642, 656], [628, 588], [650, 526]),
);
shape(pitcher, STEEL, INK, 5);
fillEllipse(712, 520, 50, 15, hex("#ffffff"), 1, 0.3);       // milk surface in pitcher
stroke(arcPts(712, 520, 50, 15, 0, Math.PI * 2, 48), 4, STEEL_D, 0.8, true);
// spout lip pointing at the mug
shape([[752, 512], [800, 548], [764, 570]], STEEL, INK, 4);
// handle, gripped by wing-tip feathers
stroke(arcPts(632, 596, 36, 48, Math.PI * 0.55, Math.PI * 1.62), 14, STEEL_D, 1);
for (let i = 0; i < 3; i++) {
  fillEllipse(648 + i * 5, 558 + i * 28, 27, 13, OWL_D, 1, 0.55);
  stroke(arcPts(648 + i * 5, 558 + i * 28, 27, 13, 0, Math.PI * 2, 32), 3.5, INK, 0.4, true);
}
// steel shine (faint, so it never reads as a second milk stream)
stroke(quad([688, 562], [680, 616], [694, 652]), 8, hex("#ffffff"), 0.3);

// the milk stream: a wobbly white ribbon from spout tip into the mug
stroke(cubic([794, 552], [800, 602], [780, 646], [786, 690]), 13, hex("#ffffff"), 0.95);
stroke(cubic([794, 552], [800, 602], [780, 646], [786, 690]), 5, FOAM, 1);
fillEllipse(808, 608, 6, 9, hex("#ffffff"), 0.9);
fillEllipse(772, 640, 5, 8, hex("#ffffff"), 0.9);

// ---------- the mug with the crooked heart ----------
// saucer
fillEllipse(788, 924, 196, 38, CREAM);
stroke(arcPts(788, 924, 196, 38, 0, Math.PI * 2, 64), 5, hex("#d9a05f"), 0.8, true);
fillEllipse(788, 920, 140, 26, hex("#f3ddba"));
// handle
stroke(arcPts(946, 806, 52, 66, -Math.PI * 0.42, Math.PI * 0.42), 26, MUG, 1);
stroke(arcPts(946, 806, 52, 66, -Math.PI * 0.42, Math.PI * 0.42), 26, INK, 0.18);
// body
const mugBody = join(
  [[618, 700], [958, 700]],
  quad([958, 700], [952, 856], [884, 904]),
  quad([884, 904], [788, 926], [692, 904]),
  quad([692, 904], [624, 856], [618, 700]),
);
shape(mugBody, MUG, INK, 6);
// mug stripes + dots
stroke(quad([622, 792], [788, 824], [954, 792]), 16, hex("#e9a13b"), 0.95);
stroke(quad([630, 846], [788, 876], [946, 846]), 10, CREAM, 0.9);
for (let i = 0; i < 5; i++) fillEllipse(682 + i * 54, 756 + Math.sin(i / 4 * Math.PI) * 10, 10, 10, CREAM, 0.9);
// ceramic shine (kept faint so it never reads as spilt milk)
stroke(quad([660, 742], [656, 800], [676, 848]), 13, hex("#ffffff"), 0.16);
// coffee surface
fillEllipse(788, 700, 172, 58, CREAM);
fillEllipse(788, 700, 158, 50, COFFEE);
stroke(arcPts(788, 700, 172, 58, 0, Math.PI * 2, 72), 6, MUG_D, 0.9, true);
// crema swirls
stroke(arcPts(724, 692, 44, 15, Math.PI * 0.9, Math.PI * 1.9), 7, hex("#a9713f"), 0.85);
stroke(arcPts(856, 712, 38, 13, Math.PI * -0.1, Math.PI * 0.9), 7, hex("#a9713f"), 0.85);
// THE crooked heart, big and unmistakable, foam-white on coffee.
// Gentle perspective squash only: it must still read as a heart at a glance,
// just a hilariously lopsided one, tipped sideways with a curling tail.
fillPoly(crookedHeart(794, 702, 4.9, 0.34, 0.52, 0.68), FOAM);
stroke(crookedHeart(794, 702, 4.9, 0.34, 0.52, 0.68), 4, hex("#e8cf9f"), 0.8, true);
// foam trail from where the stream lands up to the heart's fat lobe
fillEllipse(782, 678, 10, 5, FOAM, 0.95);
fillEllipse(764, 686, 8, 4.5, FOAM, 0.9);
// a stray foam blob that escaped, plus the drip where the stream lands
fillEllipse(706, 724, 17, 8, FOAM, 0.95);
fillEllipse(786, 690, 13, 6, hex("#ffffff"), 0.95);
fillEllipse(884, 682, 9, 5, FOAM, 0.9);

// steam curls rising past the pitcher (kept clear of the milk stream)
function steam(x: number, y: number, s: number, a: number): void {
  stroke(cubic([x, y], [x - 26 * s, y - 44 * s], [x + 28 * s, y - 78 * s], [x - 6 * s, y - 122 * s]), 11 * s, hex("#ffffff"), a);
}
steam(892, 642, 1.15, 0.55);

// proud sparkles around the heart
function sparkle(x: number, y: number, s: number): void {
  shape([[x, y - s], [x + s * 0.28, y - s * 0.28], [x + s, y], [x + s * 0.28, y + s * 0.28],
         [x, y + s], [x - s * 0.28, y + s * 0.28], [x - s, y], [x - s * 0.28, y - s * 0.28]],
        hex("#ffd97a"), null);
}
sparkle(968, 618, 20); sparkle(930, 540, 15);

// spoon resting on the saucer
stroke([[612, 946], [700, 928]], 9, STEEL_D, 1);
fillEllipse(716, 926, 24, 12, STEEL, 1, -0.2);
stroke(arcPts(716, 926, 24, 12, 0, Math.PI * 2, 40), 3.5, STEEL_D, 0.8, true);

// gentle corner warmth (soft ellipses, no scalloped stroke rings)
for (const [vx, vy] of [[0, 0], [1024, 0], [0, 1024], [1024, 1024]] as const) {
  for (let i = 6; i >= 1; i--) fillEllipse(vx, vy, i * 62, i * 62, hex("#7a3f1c"), 0.022);
}

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 3);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + x * SS + dx) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    const o = row + 1 + x * 3, n = SS * SS;
    raw[o] = Math.max(0, Math.min(255, Math.round(r / n)));
    raw[o + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
    raw[o + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(pathJoin(outDir, "entry.png"), png);
console.log(`wrote ${pathJoin(outDir, "entry.png")} (${png.length} bytes, ${W}x${H})`);
