// Builds the static site into dist/ from items/*/ and src/.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { marked } from 'marked';
import sharp from 'sharp';

const root = path.dirname(fileURLToPath(import.meta.url));
const r = (...p) => path.join(root, ...p);
const DIST = r('dist');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.heic', '.heif', '.tif', '.tiff', '.gif', '.svg']);
const VIDEO_EXT = new Set(['.mp4', '.webm']);
const STATUS_ORDER = { available: 0, reserved: 1, sold: 2, hidden: 3 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function listFiles(dir) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function toDate(value) {
  if (value instanceof Date) return value;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const fmtDay = (d) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;

function formatAvailability(value, slug) {
  if (value == null || value === '') return { text: 'Available immediately', now: true };
  if (value instanceof Date) return { text: `Pickup from ${fmtDay(value)}`, now: false };
  if (typeof value === 'string') {
    if (/^(now|immediately|asap)$/i.test(value.trim())) return { text: 'Available immediately', now: true };
    return { text: value, now: false };
  }
  if (typeof value === 'object') {
    const from = value.from ? toDate(value.from) : null;
    const to = value.to ? toDate(value.to) : null;
    if ((value.from && !from) || (value.to && !to)) {
      throw new Error(`items/${slug}/item.md: "available" dates must look like 2027-02-22`);
    }
    if (from && to) {
      const sameMonth = from.getUTCMonth() === to.getUTCMonth() && from.getUTCFullYear() === to.getUTCFullYear();
      return { text: sameMonth ? `Pickup ${fmtDay(from)}–${to.getUTCDate()}` : `Pickup ${fmtDay(from)} – ${fmtDay(to)}`, now: false };
    }
    if (from) return { text: `Pickup from ${fmtDay(from)}`, now: false };
    if (to) return { text: `Pickup until ${fmtDay(to)}`, now: false };
  }
  throw new Error(`items/${slug}/item.md: could not understand "available"`);
}

const fmtDate = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

// changelog.md: a "## 2026-12-03" heading per day, newest first, with markdown below it.
async function loadChangelog() {
  let raw;
  try {
    raw = await fs.readFile(r('changelog.md'), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const entries = [];
  for (const block of raw.split(/^##\s+/m).slice(1)) {
    const [heading, ...rest] = block.split('\n');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(heading.trim()) ? toDate(heading.trim()) : null;
    if (!date) throw new Error(`changelog.md: heading "## ${heading.trim()}" must be a date like ## 2026-12-03`);
    entries.push({ date, iso: heading.trim(), html: marked.parse(rest.join('\n').trim()) });
  }
  return entries.sort((a, b) => b.date - a.date);
}

function formatPurchased(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return `${MONTHS[value.getUTCMonth()]} ${value.getUTCFullYear()}`;
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m && MONTHS[m[2] - 1]) return `${MONTHS[m[2] - 1]} ${m[1]}`;
  return s;
}

function formatPrice(value) {
  if (value == null || value === '') return 'Make an offer';
  if (typeof value === 'number') {
    if (value === 0) return 'Free';
    return `€${value.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
  }
  const s = String(value).trim();
  return /^free$/i.test(s) ? 'Free' : s;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const prettyName = (file) => {
  const base = file.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  return base.charAt(0).toUpperCase() + base.slice(1);
};

async function loadItem(slug, config) {
  const dir = r('items', slug);
  let raw;
  try {
    raw = await fs.readFile(path.join(dir, 'item.md'), 'utf8');
  } catch {
    throw new Error(`items/${slug}/ has no item.md`);
  }
  const { data, content } = matter(raw);
  if (!data.title) throw new Error(`items/${slug}/item.md: missing "title"`);
  const status = String(data.status ?? 'available').toLowerCase();
  if (!(status in STATUS_ORDER)) throw new Error(`items/${slug}/item.md: "status" must be available, reserved, sold or hidden`);
  // hidden = unlisted: left off the main page, but published at its own address (/<folder-name>).
  const unlisted = status === 'hidden' || data.unlisted === true; // "unlisted: true" keeps a reserved/sold banner

  const outDir = path.join(DIST, 'items', slug);

  // Photos: re-encoded to WebP, which also drops EXIF (camera GPS etc.).
  let photoFiles = (await listFiles(path.join(dir, 'photos'))).filter((f) => IMAGE_EXT.has(path.extname(f).toLowerCase()));
  // Optional "photos:" list in item.md puts those files first, in that order.
  const order = (data.photos ?? []).map(String);
  for (const name of order) {
    if (!photoFiles.includes(name)) throw new Error(`items/${slug}/item.md: photo "${name}" is not in items/${slug}/photos/`);
  }
  photoFiles = [...order, ...photoFiles.filter((f) => !order.includes(f))];
  const photos = [];
  if (photoFiles.length) await fs.mkdir(path.join(outDir, 'photos'), { recursive: true });
  await Promise.all(
    photoFiles.map(async (file, i) => {
      const src = path.join(dir, 'photos', file);
      const n = i + 1;
      try {
        const full = await sharp(src).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(outDir, 'photos', `${n}.webp`));
        await sharp(src).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toFile(path.join(outDir, 'photos', `${n}-thumb.webp`));
        photos[i] = { full: `items/${slug}/photos/${n}.webp`, thumb: `items/${slug}/photos/${n}-thumb.webp`, w: full.width, h: full.height };
      } catch (err) {
        throw new Error(`items/${slug}/photos/${file}: could not read image (${err.message})`);
      }
    }),
  );

  // Videos: items/<slug>/videos/clip.mp4 with a poster image of the same name
  // (clip.jpg). The video is copied untouched, so it must already be web-ready
  // (H.264 MP4) and free of metadata. Videos follow the photos in the gallery.
  const videoDir = path.join(dir, 'videos');
  const videoDirFiles = await listFiles(videoDir);
  const videoFiles = videoDirFiles.filter((f) => VIDEO_EXT.has(path.extname(f).toLowerCase()));
  if (videoFiles.length) await fs.mkdir(path.join(outDir, 'videos'), { recursive: true });
  for (const [i, file] of videoFiles.entries()) {
    const base = file.replace(/\.[^.]+$/, '');
    const poster = videoDirFiles.find((f) => f !== file && f.replace(/\.[^.]+$/, '') === base && IMAGE_EXT.has(path.extname(f).toLowerCase()));
    if (!poster) throw new Error(`items/${slug}/videos/${file}: needs a poster image next to it, e.g. ${base}.jpg`);
    const n = i + 1;
    const ext = path.extname(file).toLowerCase();
    const src = path.join(videoDir, poster);
    const full = await sharp(src).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(outDir, 'videos', `${n}.webp`));
    await sharp(src).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toFile(path.join(outDir, 'videos', `${n}-thumb.webp`));
    await fs.copyFile(path.join(videoDir, file), path.join(outDir, 'videos', `${n}${ext}`));
    photos.push({ full: `items/${slug}/videos/${n}.webp`, thumb: `items/${slug}/videos/${n}-thumb.webp`, w: full.width, h: full.height, video: `items/${slug}/videos/${n}${ext}` });
  }

  // Attachments: copied untouched.
  const labels = data.attachments ?? {};
  const attachmentFiles = await listFiles(path.join(dir, 'attachments'));
  for (const name of Object.keys(labels)) {
    if (!attachmentFiles.includes(name)) throw new Error(`items/${slug}/item.md: attachment "${name}" is not in items/${slug}/attachments/`);
  }
  const attachments = [];
  if (attachmentFiles.length) await fs.mkdir(path.join(outDir, 'attachments'), { recursive: true });
  for (const file of attachmentFiles) {
    const src = path.join(dir, 'attachments', file);
    await fs.copyFile(src, path.join(outDir, 'attachments', file));
    const { size } = await fs.stat(src);
    attachments.push({
      label: labels[file] ?? prettyName(file),
      href: `items/${slug}/attachments/${encodeURIComponent(file)}`,
      type: path.extname(file).slice(1).toUpperCase() || 'FILE',
      size: formatSize(size),
    });
  }

  const title = String(data.title);
  return {
    slug,
    title,
    price: formatPrice(data.price),
    newPrice: data.new_price == null || data.new_price === '' ? null : formatPrice(data.new_price),
    purchased: formatPurchased(data.purchased),
    link: data.link && /^https?:\/\//.test(String(data.link)) ? String(data.link) : null,
    availability:
      status === 'reserved' ? { text: 'Reserved, awaiting pickup', now: false }
      : status === 'sold' ? { text: 'Sold', now: false }
      : formatAvailability(data.available, slug),
    status: status === 'hidden' ? 'available' : status,
    unlisted,
    category: data.category ? String(data.category) : 'Other',
    description: marked.parse(content.trim()),
    photos,
    attachments,
    mailto: `mailto:${config.email}?subject=${encodeURIComponent(title)}`,
  };
}

function renderCard(item) {
  const cover = item.photos[0];
  const media = cover
    ? `<img src="${esc(cover.thumb)}" alt="${esc(item.title)}" width="${cover.w}" height="${cover.h}" loading="lazy">`
    : `<span class="card-nophoto" aria-hidden="true">🌸</span>`;
  const nVideos = item.photos.filter((p) => p.video).length;
  const nPhotos = item.photos.length - nVideos;
  const countText = [nPhotos > 1 || (nPhotos && nVideos) ? `${nPhotos} photo${nPhotos > 1 ? 's' : ''}` : '', nVideos ? `${nVideos} video${nVideos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  const count = countText ? `<span class="card-count" aria-hidden="true">${countText}</span>` : '';
  const ribbon = item.status !== 'available' ? `<span class="ribbon ribbon-${item.status}">${item.status === 'sold' ? 'Sold' : 'Reserved'}</span>` : '';
  const extras = item.attachments.length
    ? `<p class="card-extras">${item.attachments.length} attachment${item.attachments.length > 1 ? 's' : ''}</p>`
    : '';
  const bits = [item.newPrice ? `New ${item.newPrice}` : '', item.purchased ? `bought ${item.purchased}` : ''].filter(Boolean).join(' · ');
  const history = bits ? `<p class="card-history">${esc(bits.charAt(0).toUpperCase() + bits.slice(1))}</p>` : '';
  const action =
    item.status === 'sold'
      ? `<span class="btn btn-disabled">Sold</span>`
      : `<a class="btn" href="${esc(item.mailto)}">Email me about this</a>`;
  return `
      <article class="card status-${item.status}" id="${esc(item.slug)}" data-category="${esc(item.category)}">
        <button class="card-media" type="button" data-open="${esc(item.slug)}" aria-label="View details and photos of ${esc(item.title)}">
          ${media}${count}${ribbon}
        </button>
        <div class="card-body">
          <p class="card-category">${esc(item.category)}</p>
          <h3><a href="#${esc(item.slug)}" data-open="${esc(item.slug)}">${esc(item.title)}</a></h3>
          <p class="price">${esc(item.price)}</p>
          ${history}
          <p class="avail${item.availability.now ? ' avail-now' : ''}">${esc(item.availability.text)}</p>
          ${extras}
          <div class="card-actions">
            <button class="btn btn-ghost" type="button" data-open="${esc(item.slug)}">Details</button>
            ${action}
          </div>
        </div>
      </article>`;
}

async function copyFonts() {
  // Self-hosted fonts: copy only the weights we use, woff2 only.
  const fonts = [
    { pkg: 'shippori-mincho', css: ['500.css', '700.css'] },
    { pkg: 'zen-maru-gothic', css: ['latin-400.css', 'latin-500.css', 'latin-700.css'] },
  ];
  const out = path.join(DIST, 'assets', 'fonts');
  await fs.mkdir(out, { recursive: true });
  let css = '';
  for (const { pkg, css: files } of fonts) {
    const base = r('node_modules', '@fontsource', pkg);
    for (const file of files) {
      let text = await fs.readFile(path.join(base, file), 'utf8');
      text = text.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g, '');
      for (const [, name] of text.matchAll(/url\(\.\/files\/([^)]+)\)/g)) {
        await fs.copyFile(path.join(base, 'files', name), path.join(out, name));
      }
      css += text.replace(/url\(\.\/files\//g, 'url(./');
    }
  }
  await fs.writeFile(path.join(out, 'fonts.css'), css);
}

async function main() {
  const config = JSON.parse(await fs.readFile(r('site.config.json'), 'utf8'));
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(path.join(DIST, 'assets'), { recursive: true });

  const entries = await fs.readdir(r('items'), { withFileTypes: true });
  const slugs = entries.filter((e) => e.isDirectory() && !/^[._]/.test(e.name)).map((e) => e.name).sort();
  for (const slug of slugs) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`items/${slug}: folder names may only use lowercase letters, numbers and dashes`);
  }
  const allItems = [];
  for (const slug of slugs) allItems.push(await loadItem(slug, config));
  const items = allItems.filter((i) => !i.unlisted);
  const hidden = allItems.length - items.length;
  items.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.slug.localeCompare(b.slug));

  const categories = [...new Set(items.map((i) => i.category))].sort();
  const filters =
    categories.length > 1
      ? ['All', ...categories]
          .map((c, i) => `<button type="button" class="chip${i === 0 ? ' is-active' : ''}" data-filter="${esc(i === 0 ? '' : c)}" aria-pressed="${i === 0}">${esc(c)}</button>`)
          .join('\n        ')
      : '';

  const cards = items.length
    ? items.map(renderCard).join('\n')
    : `<p class="empty">Nothing listed yet. Please check back soon.</p>`;
  const openCount = items.filter((i) => i.status !== 'sold').length;

  // "Last updated" is the day of this build, in Dutch local time.
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date());
  const changelogEntries = await loadChangelog();
  const changelog = changelogEntries.length
    ? changelogEntries.map((e) => `<li><time datetime="${e.iso}">${fmtDate(e.date)}</time><div class="changelog-body">${e.html}</div></li>`).join('\n          ')
    : `<li><div class="changelog-body"><p>No updates yet.</p></div></li>`;

  const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
  const vars = {
    title: esc(config.title),
    pageTitle: esc(config.title),
    pageUrl: esc(config.url),
    headExtra: '',
    data: json({ items, pickup: config.pickup }),
    intro: esc(config.intro),
    email: esc(config.email),
    leaving: esc(config.leaving),
    url: esc(config.url),
    area: esc(config.pickup.area),
    summary: `${openCount} item${openCount === 1 ? '' : 's'} looking for a new home`,
    filters,
    cards,
    updated: fmtDate(toDate(todayIso)),
    updatedIso: todayIso,
    changelog,
  };
  const template = await fs.readFile(r('src', 'template.html'), 'utf8');
  const render = (v) =>
    template.replace(/\{\{(\w+)\}\}/g, (m, key) => {
      if (!(key in v)) throw new Error(`template.html: unknown placeholder ${m}`);
      return v[key];
    });
  await fs.writeFile(path.join(DIST, 'index.html'), render(vars));

  // Every item also gets its own address, /<folder-name>, which opens it straight away.
  // For hidden items this is the only way in, and search engines are asked not to index it.
  const reserved = new Set(['assets', 'items']);
  for (const item of allItems) {
    if (reserved.has(item.slug)) throw new Error(`items/${item.slug}: this folder name is used by the site itself, please pick another`);
    const cover = item.photos[0];
    const head = [
      '<base href="../">',
      item.unlisted ? '<meta name="robots" content="noindex">' : '',
      cover ? `<meta property="og:image" content="${esc(`${config.url}/${cover.full}`)}">` : '',
    ].filter(Boolean).join('\n  ');
    await fs.mkdir(path.join(DIST, item.slug), { recursive: true });
    await fs.writeFile(
      path.join(DIST, item.slug, 'index.html'),
      render({
        ...vars,
        pageTitle: esc(item.title),
        pageUrl: esc(`${config.url}/${item.slug}`),
        headExtra: head,
        data: json({ items: item.unlisted ? [...items, item] : items, pickup: config.pickup, open: item.slug }),
      }),
    );
  }

  for (const f of ['styles.css', 'app.js', 'sakura.js', 'scene-day.webp', 'scene-night.webp']) await fs.copyFile(r('src', f), path.join(DIST, 'assets', f));
  await fs.copyFile(r('node_modules', 'leaflet', 'dist', 'leaflet.js'), path.join(DIST, 'assets', 'leaflet.js'));
  await fs.copyFile(r('node_modules', 'leaflet', 'dist', 'leaflet.css'), path.join(DIST, 'assets', 'leaflet.css'));
  await copyFonts();
  await fs.copyFile(r('CNAME'), path.join(DIST, 'CNAME'));
  await fs.writeFile(path.join(DIST, '.nojekyll'), '');

  console.log(`Built ${items.length} item${items.length === 1 ? '' : 's'} into dist/${hidden ? ` (${hidden} hidden: reachable only at their own address)` : ''}`);
}

main().catch((err) => {
  console.error(`\nBuild failed: ${err.message}\n`);
  process.exit(1);
});
