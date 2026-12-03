// Falling cherry-blossom petals on a fixed canvas behind the page.
(() => {
  const canvas = document.getElementById('sakura');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const COLORS = ['#ffd1dc', '#ffb7c9', '#f8a5bb', '#ffe4ea', '#f6c1d0'];

  let w = 0;
  let h = 0;
  let dpr = 1;
  let petals = [];
  let raf = 0;
  let last = 0;

  const rand = (a, b) => a + Math.random() * (b - a);

  function makePetal(anywhere) {
    const depth = rand(0.45, 1); // nearer petals are bigger, faster, more opaque
    return {
      x: rand(-0.1 * w, 1.1 * w),
      y: anywhere ? rand(-20, h) : rand(-60, -20),
      size: rand(7, 15) * depth,
      vy: rand(28, 62) * depth,
      vx: rand(-8, 22) * depth,
      sway: rand(12, 34),
      swaySpeed: rand(0.5, 1.4),
      phase: rand(0, Math.PI * 2),
      rot: rand(0, Math.PI * 2),
      rotSpeed: rand(-1.2, 1.2),
      flip: rand(0, Math.PI * 2),
      flipSpeed: rand(0.8, 2.6),
      alpha: 0.45 + depth * 0.45,
      color: COLORS[(Math.random() * COLORS.length) | 0],
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const target = Math.max(14, Math.min(70, Math.round((w * h) / 26000)));
    while (petals.length < target) petals.push(makePetal(true));
    petals.length = target;
  }

  function drawPetal(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(Math.cos(p.flip) * 0.75 + 0.25 * Math.sign(Math.cos(p.flip) || 1), 1);
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = p.color;
    const s = p.size;
    ctx.beginPath();
    ctx.moveTo(0, s); // stem end
    ctx.bezierCurveTo(s * 0.9, s * 0.45, s * 0.8, -s * 0.7, s * 0.22, -s);
    ctx.lineTo(0, -s * 0.72); // the notch at the tip
    ctx.lineTo(-s * 0.22, -s);
    ctx.bezierCurveTo(-s * 0.8, -s * 0.7, -s * 0.9, s * 0.45, 0, s);
    ctx.fill();
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      p.phase += p.swaySpeed * dt;
      p.x += (p.vx + Math.sin(p.phase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.rot += p.rotSpeed * dt;
      p.flip += p.flipSpeed * dt;
      if (p.y > h + 30 || p.x > w * 1.15 || p.x < -w * 0.15) petals[i] = makePetal(false);
      drawPetal(petals[i]);
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (raf || reduce.matches || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function sync() {
    stop();
    if (reduce.matches) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } else {
      start();
    }
  }

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  reduce.addEventListener('change', sync);
  resize();
  sync();
})();
