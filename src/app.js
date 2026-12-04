(() => {
  const data = JSON.parse(document.getElementById('site-data').textContent);
  const items = new Map(data.items.map((item) => [item.slug, item]));
  const $ = (id) => document.getElementById(id);

  // ---- Category filter ----
  const chips = [...document.querySelectorAll('.chip')];
  chips.forEach((chip) =>
    chip.addEventListener('click', () => {
      const filter = chip.dataset.filter;
      chips.forEach((c) => {
        const active = c === chip;
        c.classList.toggle('is-active', active);
        c.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('.card').forEach((card) => {
        card.hidden = Boolean(filter) && card.dataset.category !== filter;
      });
    }),
  );

  // ---- Item dialog with photo gallery ----
  const dialog = $('item-dialog');
  const gallery = dialog.querySelector('.gallery');
  const stage = dialog.querySelector('.gallery-stage');
  const img = $('dlg-img');
  const video = $('dlg-video');
  const thumbs = $('dlg-thumbs');
  let current = null;
  let index = 0;

  function el(tag, props = {}, children = []) {
    const node = Object.assign(document.createElement(tag), props);
    children.forEach((c) => node.append(c));
    return node;
  }

  function show(i) {
    const photos = current.photos;
    if (!photos.length) return;
    index = (i + photos.length) % photos.length;
    const media = photos[index];
    const isVideo = Boolean(media.video);
    video.pause();
    stage.classList.toggle('is-video', isVideo);
    img.hidden = isVideo;
    video.hidden = !isVideo;
    if (isVideo) {
      video.poster = media.full;
      video.src = media.video;
      video.setAttribute('aria-label', `${current.title}, video`);
    } else {
      video.removeAttribute('src');
      video.load();
      img.src = media.full;
      img.alt = `${current.title}, photo ${index + 1} of ${photos.length}`;
    }
    $('dlg-counter').textContent = `${index + 1} / ${photos.length}`;
    [...thumbs.children].forEach((t, n) => {
      t.setAttribute('aria-current', String(n === index));
      if (n === index) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function open(slug, updateHash = true) {
    const item = items.get(slug);
    if (!item) return;
    current = item;
    $('dlg-category').textContent = item.category;
    $('dlg-title').textContent = item.status === 'available' ? item.title : `${item.title} (${item.status})`;
    $('dlg-price').textContent = item.price;
    for (const [id, value] of [['dlg-purchased', item.purchased], ['dlg-new', item.newPrice]]) {
      $(id).textContent = value ?? 'Not known';
      $(id).classList.toggle('is-unknown', !value);
    }
    $('dlg-link').hidden = !item.link;
    if (item.link) $('dlg-link').href = item.link;
    const avail = $('dlg-avail');
    avail.textContent = item.availability.text;
    avail.classList.toggle('avail-now', item.availability.now);
    $('dlg-desc').innerHTML = item.description; // built from the owner's own markdown

    const ribbon = $('dlg-ribbon');
    ribbon.hidden = item.status === 'available';
    ribbon.className = `ribbon ribbon-${item.status}`;
    ribbon.textContent = item.status === 'sold' ? 'Sold' : 'Reserved';

    const att = $('dlg-attachments');
    att.replaceChildren();
    if (item.attachments.length) {
      att.append(
        el('p', { className: 'attachments-title', textContent: 'Attachments' }),
        el(
          'ul',
          { className: 'attachments' },
          item.attachments.map((a) =>
            el('li', {}, [
              el('a', { href: a.href, target: '_blank', rel: 'noopener' }, [
                el('span', { className: 'att-type', textContent: a.type }),
                el('span', { className: 'att-label', textContent: a.label }),
                el('span', { className: 'att-size', textContent: a.size }),
              ]),
            ]),
          ),
        ),
      );
    }

    const mail = $('dlg-mail');
    mail.href = item.mailto;
    mail.hidden = item.status === 'sold';
    $('dlg-copy').textContent = 'Copy link';

    gallery.classList.toggle('is-empty', item.photos.length === 0);
    gallery.classList.toggle('is-single', item.photos.length === 1);
    thumbs.replaceChildren(
      ...item.photos.map((p, n) => {
        const b = el('button', { type: 'button', ariaLabel: p.video ? `Video ${n + 1}` : `Photo ${n + 1}`, className: p.video ? 'is-video' : '' }, [el('img', { src: p.thumb, alt: '', loading: 'lazy' })]);
        b.addEventListener('click', () => show(n));
        return b;
      }),
    );
    show(0);

    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    if (updateHash) history.replaceState(null, '', `#${slug}`);
  }

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-open]');
    if (!trigger) return;
    e.preventDefault();
    open(trigger.dataset.open);
  });

  dialog.querySelector('.dlg-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close(); // click on the backdrop
  });
  dialog.addEventListener('close', () => {
    video.pause();
    current = null;
    // back to the main page's address (item pages live one folder down)
    history.replaceState(null, '', new URL('.', document.baseURI).pathname);
  });
  dialog.querySelector('.prev').addEventListener('click', () => show(index - 1));
  dialog.querySelector('.next').addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', (e) => {
    if (!current) return;
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });

  // Swipe between photos
  let startX = null;
  stage.addEventListener('pointerdown', (e) => {
    startX = e.target.closest('.gallery-nav, video') ? null : e.clientX;
  });
  stage.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 40) show(index + (dx < 0 ? 1 : -1));
  });
  stage.addEventListener('pointercancel', () => (startX = null));

  $('dlg-copy').addEventListener('click', async () => {
    const btn = $('dlg-copy');
    try {
      await navigator.clipboard.writeText(location.href);
      btn.textContent = 'Link copied';
    } catch {
      btn.textContent = 'Copy the address bar';
    }
  });

  // Deep links: /#item-slug opens that item
  const fromHash = () => {
    const slug = decodeURIComponent(location.hash.slice(1));
    if (items.has(slug)) open(slug, false);
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
  // Item pages (/item-slug) open their item straight away
  if (data.open && !dialog.open) open(data.open, false);

  // ---- Approximate pickup map ----
  const mapEl = $('map');
  if (mapEl && window.L) {
    const { lat, lng, radiusMeters } = data.pickup;
    const map = L.map(mapEl, { scrollWheelZoom: false, zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.fitBounds(L.latLng(lat, lng).toBounds(radiusMeters * 8));
    const circle = L.circle([lat, lng], {
      radius: radiusMeters,
      color: '#c2526f',
      weight: 2,
      fillColor: '#e58aa3',
      fillOpacity: 0.3,
    }).addTo(map);
    circle.bindTooltip('Pickup here');
  }
})();
