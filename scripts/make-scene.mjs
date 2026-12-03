// Paints the background landscape (Mount Fuji, river, sakura trees) procedurally
// and saves it as src/scene-day.webp and src/scene-night.webp.
// Run with: npm run scene
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 2400;
const H = 1200;
const HZ = 560; // horizon

const PALETTES = {
  day: {
    sky: ['#fbe3ea', '#d5e6f5', '#e6eef6', '#fdeee2'],
    sun: '#fffaf0', sunGlow: '#fff3d6', sunOpacity: 0.9,
    stars: 0,
    cloud: '#ffffff', cloudOpacity: 0.75,
    fuji: ['#7f93bb', '#aebcd8', '#dfe5f0'], snow: '#ffffff', snowShade: '#b9c6e0',
    hills: ['#b7c4d6', '#9fb4b5', '#86a48d'], hillBloom: '#f3bfd0',
    mist: '#ffffff', mistOpacity: 0.7,
    pagoda: '#5d5570',
    ground: ['#c4d9a2', '#8fbb6c', '#5c9447'],
    grass: (r) => `hsl(${88 + r() * 30},${32 + r() * 22}%,${34 + r() * 30}%)`,
    water: ['#eaf3f8', '#a9d0e6', '#5f9cc4', '#3f7fad'],
    shimmer: '#ffffff', shimmerDark: '#3f6f93', bankEdge: '#3f5a36',
    trunk: '#3a2826', trunkLight: '#7a5a52',
    bloom: ['#fff5f8', '#ffe6ee', '#fdd2df', '#f8b9cc', '#f09fba', '#e383a6', '#cf6a92'],
    bloomUnder: '#c9608a', reflect: '#f4a8c2', petal: '#ffe3ec',
    bridge: '#cf432c', bridgeDark: '#7c2318',
    shadow: '#1f3320', lantern: null,
    haze: '#f6eef2', hazeOpacity: 0.35,
  },
  night: {
    sky: ['#1b1420', '#1d1b3a', '#2b2a55', '#4a3a66'],
    sun: '#fdf6dc', sunGlow: '#cfd3ff', sunOpacity: 0.95,
    stars: 260,
    cloud: '#8f8ab8', cloudOpacity: 0.16,
    fuji: ['#2c3154', '#3a4068', '#4d4f78'], snow: '#c9cde8', snowShade: '#6f76a6',
    hills: ['#2c2f4f', '#232a40', '#1c2632'], hillBloom: '#8d5f7f',
    mist: '#8f8fc0', mistOpacity: 0.3,
    pagoda: '#14121f',
    ground: ['#27342f', '#1c2a24', '#131d18'],
    grass: (r) => `hsl(${110 + r() * 40},${18 + r() * 16}%,${10 + r() * 12}%)`,
    water: ['#5a5c8c', '#343b68', '#1f2a4c', '#151d38'],
    shimmer: '#dfe3ff', shimmerDark: '#0c1226', bankEdge: '#0a100c',
    trunk: '#150e10', trunkLight: '#4a3336',
    bloom: ['#ffeef4', '#fbd3e0', '#f2b3c9', '#e597b4', '#cf7b9f', '#b0628a', '#8a4a72'],
    bloomUnder: '#5b2d55', reflect: '#c97aa4', petal: '#e9b9cc',
    bridge: '#a5382a', bridgeDark: '#3d130f',
    shadow: '#000000', lantern: '#ffb45e',
    haze: '#1b1420', hazeOpacity: 0.25,
  },
};

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => n.toFixed(1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function noise1(rand) {
  const g = Array.from({ length: 256 }, () => rand());
  return (x) => {
    const i = Math.floor(x);
    const t = x - i;
    const s = t * t * (3 - 2 * t);
    return g[i & 255] * (1 - s) + g[(i + 1) & 255] * s;
  };
}

// River geometry, t = 0 at the horizon, 1 at the bottom edge.
const ry = (t) => HZ + t * (H - HZ);
const rcx = (t) => 1190 + 170 * Math.sin(t * 5.2 + 0.6) * (0.25 + 0.9 * t) - 80 * t;
const rw = (t) => 16 + 1000 * Math.pow(t, 1.7);
const rleft = (t) => rcx(t) - rw(t) / 2;
const rright = (t) => rcx(t) + rw(t) / 2;
const scaleAt = (t) => 0.06 + 1.25 * t;

function riverPath() {
  const L = [];
  const R = [];
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    L.push(`${f(rleft(t))} ${f(ry(t))}`);
    R.push(`${f(rright(t))} ${f(ry(t))}`);
  }
  return `M${L.join('L')}L${R.reverse().join('L')}Z`;
}

function ridge(rand, base, amp, freq) {
  const n = noise1(rand);
  const pts = [];
  let d = `M0 ${H}`;
  for (let x = 0; x <= W; x += 10) {
    const y = base - amp * (n(x * freq) * 0.6 + n(x * freq * 2.7 + 40) * 0.28 + n(x * freq * 6.3 + 90) * 0.12);
    pts.push([x, y]);
    d += `L${x} ${f(y)}`;
  }
  return { d: `${d}L${W} ${H}Z`, pts };
}

function tree(P, id, x, baseY, s, seed, lean) {
  const rand = mulberry32(seed);
  const segs = [];
  const pts = [];
  const MAXD = 8;
  function branch(x0, y0, angle, len, width, depth) {
    const x1 = x0 + Math.cos(angle) * len;
    const y1 = y0 + Math.sin(angle) * len;
    const bend = (rand() - 0.5) * len * 0.35;
    const mx = (x0 + x1) / 2 - Math.sin(angle) * bend;
    const my = (y0 + y1) / 2 + Math.cos(angle) * bend;
    segs.push({ d: `M${f(x0)} ${f(y0)}Q${f(mx)} ${f(my)} ${f(x1)} ${f(y1)}`, w: width, depth });
    if (depth <= 5) pts.push([x1, y1]);
    if (depth <= 3) pts.push([mx, my]);
    if (depth === 0 || width < 0.35) return;
    const kids = depth < 6 && rand() < 0.3 ? 3 : 2;
    const side = rand() < 0.5 ? 1 : -1;
    for (let k = 0; k < kids; k++) {
      const dir = k === 0 ? side : k === 1 ? -side : 0;
      let a = angle + dir * (0.28 + rand() * 0.5) + (rand() - 0.5) * 0.2;
      if (depth <= 4) a += 0.1 * Math.sign(Math.cos(a)); // tips droop a little
      a = clamp(a, -Math.PI - 0.25, 0.25);
      branch(x1, y1, a, len * (0.7 + rand() * 0.16), width * 0.7, depth - 1);
    }
  }
  branch(x, baseY, -Math.PI / 2 + lean, 150 * s, 30 * s, MAXD);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [px, py] of pts) {
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  const per = Math.round(3 + 5 * Math.min(s, 1));
  const blooms = [];
  let under = '';
  for (const [px, py] of pts) {
    if (rand() < 0.55) under += `<circle cx="${f(px)}" cy="${f(py)}" r="${f((14 + rand() * 14) * s)}"/>`;
    for (let i = 0; i < per; i++) {
      const a = rand() * Math.PI * 2;
      const r = (rand() + rand()) * 14 * s;
      const cx = px + Math.cos(a) * r;
      const cy = py + Math.sin(a) * r * 0.8;
      const shade = clamp(((cx - minX) / (maxX - minX)) * 0.4 + ((cy - minY) / (maxY - minY)) * 0.6 + (rand() - 0.5) * 0.5, 0, 0.999);
      blooms.push({ cx, cy, r: Math.max(1.2, (3 + rand() * 5.5) * s), shade, o: 0.75 + rand() * 0.25 });
    }
  }
  blooms.sort((a, b) => b.shade - a.shade);

  const out = [];
  // contact shadow and fallen petals
  out.push(`<ellipse cx="${f(x + 30 * s)}" cy="${f(baseY + 6 * s)}" rx="${f(300 * s)}" ry="${f(34 * s)}" fill="${P.shadow}" opacity="0.28" filter="url(#blur${id})"/>`);
  let fallen = '';
  for (let i = 0; i < 150 * Math.min(1, s + 0.3); i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    fallen += `<ellipse cx="${f(x + Math.cos(a) * r * 330 * s)}" cy="${f(baseY + 8 * s + Math.sin(a) * r * 46 * s)}" rx="${f(Math.max(0.9, 3.2 * s))}" ry="${f(Math.max(0.6, 1.7 * s))}" opacity="${f(0.4 + rand() * 0.5)}"/>`;
  }
  out.push(`<g fill="${P.petal}">${fallen}</g>`);
  if (P.lantern && s > 0.2) {
    out.push(`<circle cx="${f(x)}" cy="${f(baseY - 190 * s)}" r="${f(330 * s)}" fill="url(#lantern)"/>`);
  }
  out.push(`<g fill="${P.bloomUnder}" opacity="0.3" filter="url(#blur${id})">${under}</g>`);
  out.push(`<g fill="none" stroke="${P.trunk}" stroke-linecap="round">${segs.map((g) => `<path d="${g.d}" stroke-width="${f(Math.max(0.5, g.w))}"/>`).join('')}</g>`);
  out.push(`<g fill="none" stroke="${P.trunkLight}" stroke-linecap="round" opacity="0.55" transform="translate(${f(-4 * s)} 0)">${segs.filter((g) => g.depth >= 5).map((g) => `<path d="${g.d}" stroke-width="${f(g.w * 0.3)}"/>`).join('')}</g>`);
  const n = P.bloom.length;
  out.push(blooms.map((b) => `<circle cx="${f(b.cx)}" cy="${f(b.cy)}" r="${f(b.r)}" fill="${P.bloom[Math.floor(b.shade * n)]}" opacity="${b.o.toFixed(2)}"/>`).join(''));
  const defs = `<filter id="blur${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${f(Math.max(1, 9 * s))}"/></filter>`;
  const body = `<g${s < 0.22 ? ' opacity="0.86"' : ''}>${out.join('')}</g>`;
  return { defs, body, canopy: { x, y: baseY - 330 * s, s } };
}

function scene(P) {
  const rand = mulberry32(20270228);
  const defs = [];
  const out = [];
  const river = riverPath();

  defs.push(`<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.sky[0]}"/><stop offset="0.3" stop-color="${P.sky[1]}"/><stop offset="0.75" stop-color="${P.sky[2]}"/><stop offset="1" stop-color="${P.sky[3]}"/></linearGradient>`);
  defs.push(`<linearGradient id="fuji" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.fuji[0]}"/><stop offset="0.6" stop-color="${P.fuji[1]}"/><stop offset="1" stop-color="${P.fuji[2]}"/></linearGradient>`);
  defs.push(`<linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.ground[0]}"/><stop offset="0.35" stop-color="${P.ground[1]}"/><stop offset="1" stop-color="${P.ground[2]}"/></linearGradient>`);
  defs.push(`<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.water[0]}"/><stop offset="0.2" stop-color="${P.water[1]}"/><stop offset="0.6" stop-color="${P.water[2]}"/><stop offset="1" stop-color="${P.water[3]}"/></linearGradient>`);
  defs.push(`<linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.mist}" stop-opacity="0"/><stop offset="0.7" stop-color="${P.mist}" stop-opacity="${P.mistOpacity}"/><stop offset="1" stop-color="${P.mist}" stop-opacity="${P.mistOpacity * 0.5}"/></linearGradient>`);
  defs.push(`<radialGradient id="glow"><stop offset="0" stop-color="${P.sunGlow}" stop-opacity="0.75"/><stop offset="1" stop-color="${P.sunGlow}" stop-opacity="0"/></radialGradient>`);
  if (P.lantern) defs.push(`<radialGradient id="lantern"><stop offset="0" stop-color="${P.lantern}" stop-opacity="0.3"/><stop offset="0.5" stop-color="${P.lantern}" stop-opacity="0.1"/><stop offset="1" stop-color="${P.lantern}" stop-opacity="0"/></radialGradient>`);
  for (const sd of [1.2, 3, 8, 18]) defs.push(`<filter id="b${String(sd).replace('.', '_')}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${sd}"/></filter>`);
  defs.push(`<clipPath id="river"><path d="${river}"/></clipPath>`);

  // ---- sky
  out.push(`<rect width="${W}" height="${HZ + 4}" fill="url(#sky)"/>`);
  let stars = '';
  for (let i = 0; i < P.stars; i++) stars += `<circle cx="${f(rand() * W)}" cy="${f(rand() * (HZ - 60))}" r="${f(0.6 + rand() * 1.5)}" opacity="${f(0.3 + rand() * 0.7)}"/>`;
  if (stars) out.push(`<g fill="#fff">${stars}</g>`);
  out.push(`<circle cx="1830" cy="230" r="240" fill="url(#glow)"/><circle cx="1830" cy="230" r="44" fill="${P.sun}" opacity="${P.sunOpacity}"/>`);
  let clouds = '';
  for (const [cx, cy, n] of [[420, 250, 9], [980, 150, 6], [2080, 330, 8], [1500, 420, 6], [160, 430, 6]]) {
    for (let i = 0; i < n; i++) clouds += `<ellipse cx="${f(cx + (rand() - 0.5) * 380)}" cy="${f(cy + (rand() - 0.5) * 34)}" rx="${f(70 + rand() * 120)}" ry="${f(12 + rand() * 16)}"/>`;
  }
  out.push(`<g fill="${P.cloud}" opacity="${P.cloudOpacity}" filter="url(#b18)">${clouds}</g>`);

  // ---- Mount Fuji
  const fx = 1280;
  const fy = 215;
  const fuji = `M${fx - 760} ${HZ + 10}Q${fx - 300} ${HZ - 130} ${fx - 74} ${fy + 8}L${fx - 44} ${fy - 1}L${fx - 12} ${fy + 5}L${fx + 24} ${fy - 3}L${fx + 70} ${fy + 8}Q${fx + 300} ${HZ - 130} ${fx + 780} ${HZ + 10}Z`;
  defs.push(`<clipPath id="fujiclip"><path d="${fuji}"/></clipPath>`);
  out.push(`<path d="${fuji}" fill="url(#fuji)"/>`);
  let snow = `M${fx - 500} ${fy - 30}L${fx + 500} ${fy - 30}`;
  const fingers = [];
  for (let x = fx + 330; x >= fx - 330; x -= 9 + rand() * 13) {
    const edge = 1 - Math.abs(x - fx) / 330;
    const tip = fingers.length % 2 === 0;
    fingers.push(`L${f(x)} ${f(fy + (tip ? 92 + rand() * 62 : 70 + rand() * 26) + (1 - edge) * 30)}`);
  }
  snow += `L${fx + 500} ${fy + 140}${fingers.join('')}L${fx - 500} ${fy + 140}Z`;
  out.push(`<g clip-path="url(#fujiclip)"><path d="${snow}" fill="${P.snow}" filter="url(#b3)"/><path d="M${fx + 6} ${fy - 30}L${fx + 60} ${fy + 60}L${fx + 40} ${fy + 150}L${fx + 150} ${fy + 320}L${fx + 600} ${fy + 320}L${fx + 600} ${fy - 30}Z" fill="${P.snowShade}" opacity="0.4" filter="url(#b8)"/></g>`);

  // ---- layered hills with mountain cherry
  const hillDefs = [[HZ - 22, 120, 0.0021, 'b3'], [HZ - 6, 86, 0.0034, 'b1_2'], [HZ + 4, 52, 0.0052, null]];
  hillDefs.forEach(([base, amp, freq, blur], i) => {
    const h = ridge(rand, base, amp, freq);
    out.push(`<path d="${h.d}" fill="${P.hills[i]}"${blur ? ` filter="url(#${blur})"` : ''}/>`);
    let dots = '';
    for (const [x, y] of h.pts) {
      if (rand() < 0.4) dots += `<circle cx="${f(x + rand() * 10)}" cy="${f(y + 4 + rand() * (HZ - y) * 0.8)}" r="${f(3 + rand() * (5 + i * 3))}" opacity="${f(0.35 + rand() * 0.5)}"/>`;
    }
    out.push(`<g fill="${P.hillBloom}" filter="url(#b1_2)">${dots}</g>`);
    if (i === 0) {
      // five-storey pagoda on the far hillside
      const px = 610;
      let py = HZ - 44;
      let pg = `<rect x="${px - 30}" y="${py}" width="60" height="30"/>`;
      for (let k = 0; k < 5; k++) {
        const w = 52 - k * 7;
        pg += `<path d="M${px - w} ${py - 3}Q${px - w * 0.6} ${py} ${px - w * 0.42} ${py - 9}L${px + w * 0.42} ${py - 9}Q${px + w * 0.6} ${py} ${px + w} ${py - 3}L${px + w * 0.55} ${py + 3}L${px - w * 0.55} ${py + 3}Z"/><rect x="${f(px - w * 0.36)}" y="${py - 20}" width="${f(w * 0.72)}" height="12"/>`;
        py -= 20;
      }
      pg += `<rect x="${px - 1.5}" y="${py - 22}" width="3" height="32"/>`;
      out.push(`<g fill="${P.pagoda}" opacity="0.82">${pg}</g>`);
    }
  });
  out.push(`<rect x="0" y="${HZ - 190}" width="${W}" height="200" fill="url(#mist)"/>`);

  // ---- far line of cherry trees along the horizon
  let far = '';
  for (let x = -10; x < W + 10; x += 5 + rand() * 9) {
    if (Math.abs(x - 1214) < 16) continue;
    far += `<circle cx="${f(x)}" cy="${f(HZ - 4 - rand() * 14)}" r="${f(5 + rand() * 10)}" fill="${P.bloom[1 + Math.floor(rand() * 5)]}" opacity="${f(0.7 + rand() * 0.3)}"/>`;
  }

  // ---- ground
  out.push(`<rect x="0" y="${HZ}" width="${W}" height="${H - HZ}" fill="url(#ground)"/>`);
  out.push(`<g filter="url(#b1_2)">${far}</g>`);
  let grass = '';
  for (let i = 0; i < 5200; i++) {
    const t = Math.pow(rand(), 0.75);
    const x = rand() * W;
    if (x > rleft(t) - 4 && x < rright(t) + 4) continue;
    const len = 2 + 15 * t;
    grass += `<path d="M${f(x)} ${f(ry(t))}l${f((rand() - 0.5) * len * 0.7)} ${f(-len)}" stroke="${P.grass(rand)}" stroke-width="${f(0.8 + 2.2 * t)}" opacity="${f(0.35 + rand() * 0.45)}"/>`;
  }
  out.push(`<g fill="none" stroke-linecap="round">${grass}</g>`);

  // ---- trees (built now so the river can reflect them)
  const spots = [];
  [0.05, 0.09, 0.14, 0.21, 0.3, 0.42, 0.58, 0.8].forEach((t) => spots.push([rleft(t) - scaleAt(t) * (250 + rand() * 120) - 10, t, 0.1]));
  [0.06, 0.11, 0.17, 0.25, 0.36, 0.5, 0.68, 0.9].forEach((t) => spots.push([rright(t) + scaleAt(t) * (250 + rand() * 120) + 10, t, -0.1]));
  [[520, 0.2], [330, 0.38], [80, 0.3], [120, 0.64], [1960, 0.2], [2050, 0.42], [2330, 0.33], [2290, 0.74], [760, 0.1], [1650, 0.12], [1750, 0.27], [1000, 0.04], [1420, 0.045]].forEach(([x, t]) => spots.push([x, t, (rand() - 0.5) * 0.2]));
  spots.sort((a, b) => a[1] - b[1]);
  const trees = spots.map(([x, t, lean], i) => ({ t, ...tree(P, i, x, ry(t), scaleAt(t) * (0.9 + rand() * 0.25), 1000 + i * 7919, lean) }));
  trees.forEach((tr) => defs.push(tr.defs));

  // ---- river
  let water = `<path d="${river}" fill="url(#water)"/>`;
  let refl = '';
  for (const { canopy: c } of trees) refl += `<ellipse cx="${f(c.x)}" cy="${f(c.y + 560 * c.s)}" rx="${f(300 * c.s)}" ry="${f(210 * c.s)}"/>`;
  water += `<g fill="${P.reflect}" opacity="0.2" filter="url(#b18)">${refl}</g>`;
  water += `<ellipse cx="1830" cy="${HZ + 300}" rx="90" ry="330" fill="${P.sunGlow}" opacity="0.22" filter="url(#b18)"/>`;
  let shimmer = '';
  let dark = '';
  for (let i = 0; i < 520; i++) {
    const t = Math.pow(rand(), 0.8);
    const w = rw(t);
    const len = w * (0.03 + rand() * 0.14);
    const x = rleft(t) + rand() * (w - len);
    const line = `<path d="M${f(x)} ${f(ry(t))}h${f(len)}" stroke-width="${f(0.8 + 2.6 * t)}" opacity="${f(0.12 + rand() * 0.4)}"/>`;
    if (i % 3 === 0) dark += line; else shimmer += line;
  }
  water += `<g stroke="${P.shimmerDark}" stroke-linecap="round" opacity="0.5">${dark}</g><g stroke="${P.shimmer}" stroke-linecap="round">${shimmer}</g>`;
  let drift = '';
  for (let i = 0; i < 420; i++) {
    const t = Math.pow(rand(), 0.7);
    const w = rw(t);
    const u = rand() < 0.7 ? (rand() < 0.5 ? rand() * rand() * 0.5 : 1 - rand() * rand() * 0.5) : rand();
    drift += `<ellipse cx="${f(rleft(t) + u * w)}" cy="${f(ry(t))}" rx="${f(0.8 + 3.4 * t)}" ry="${f(0.5 + 1.6 * t)}" opacity="${f(0.45 + rand() * 0.5)}"/>`;
  }
  water += `<g fill="${P.petal}">${drift}</g>`;
  out.push(`<g clip-path="url(#river)">${water}</g>`);
  out.push(`<path d="${river}" fill="none" stroke="${P.bankEdge}" stroke-width="5" opacity="0.4" filter="url(#b3)"/>`);

  // ---- arched vermilion bridge
  const bt = 0.34;
  const bx = rcx(bt);
  const by = ry(bt);
  const half = rw(bt) / 2 + 46;
  const rise = 44;
  const q = (u, lift) => [bx - half + 2 * half * u, by - lift - 4 * rise * u * (1 - u) * 0.5 * 2 * 0.5];
  const arc = (lift) => `M${f(bx - half)} ${f(by - lift)}Q${f(bx)} ${f(by - lift - rise)} ${f(bx + half)} ${f(by - lift)}`;
  let posts = '';
  for (let i = 0; i <= 10; i++) {
    const [qx, qy] = q(i / 10, 0);
    posts += `<path d="M${f(qx)} ${f(qy)}v-19"/>`;
  }
  const bridge = `<path d="${arc(-9)}" stroke="${P.bridgeDark}" stroke-width="5"/><path d="M${f(bx - half * 0.45)} ${f(by - 14)}v26M${f(bx + half * 0.45)} ${f(by - 14)}v26" stroke="${P.bridgeDark}" stroke-width="6"/><path d="${arc(0)}" stroke="${P.bridge}" stroke-width="9"/><g stroke="${P.bridge}" stroke-width="3.2">${posts}</g><path d="${arc(15)}" stroke="${P.bridge}" stroke-width="3.6"/>`;
  const bridgeLayer = `<g clip-path="url(#river)"><g fill="none" opacity="0.3" filter="url(#b3)" transform="translate(0 ${f(2 * by + 14)}) scale(1 -1)">${bridge}</g></g><g fill="none" stroke-linecap="round">${bridge}</g>`;

  let bridged = false;
  for (const tr of trees) {
    if (!bridged && tr.t > bt) {
      out.push(bridgeLayer);
      bridged = true;
    }
    out.push(tr.body);
  }

  // soft haze that blends the distance into the page
  defs.push(`<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.haze}" stop-opacity="${P.hazeOpacity}"/><stop offset="1" stop-color="${P.haze}" stop-opacity="0"/></linearGradient>`);
  out.push(`<rect x="0" y="${HZ - 60}" width="${W}" height="300" fill="url(#haze)"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs.join('')}</defs>${out.join('')}</svg>`;
}

for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(PALETTES)) {
  const svg = scene(PALETTES[name]);
  const file = path.join(root, 'src', `scene-${name}.webp`);
  const info = await sharp(Buffer.from(svg), { unlimited: true }).webp({ quality: 84 }).toFile(file);
  console.log(`${path.relative(root, file)}  ${info.width}x${info.height}  ${(info.size / 1024).toFixed(0)} KB  (svg ${(svg.length / 1e6).toFixed(1)} MB)`);
}
