const jitter = (min, max) => min + Math.random() * (max - min);

function drawFringe(context, center, core, height, side) {
  const steps = Math.ceil(height / 9);
  context.beginPath();
  context.moveTo(center + side * core * .8, 0);
  for (let i = 0; i <= steps; i++) {
    const at = i / steps;
    const taper = Math.min(1, at * 20, (1 - at) * 18);
    const reach = core + jitter(.5, 2 + core) * taper;
    context.lineTo(center + side * reach, height * at);
  }
  context.lineTo(center + side * core * .8, height);
  context.closePath();
  context.fill();
}

function drawArc(context, arc, center, core, color, now) {
  const age = (now - arc.start) / arc.life;
  const x = center + arc.side * core;
  const y = arc.y - age * 5;
  context.beginPath();
  arc.shape.forEach((reach, i) => {
    const px = x + arc.side * arc.width * reach;
    const py = y - i * arc.length / (arc.shape.length - 1);
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.globalAlpha = (1 - age) * .88;
  context.lineWidth = 3;
  context.strokeStyle = color;
  context.stroke();
  context.globalAlpha *= .82;
  context.lineWidth = .85;
  context.strokeStyle = '#fff';
  context.stroke();
}

export function createPlasma(saber, reducedMotion) {
  const surfaces = [...saber.querySelectorAll('.plasma')].flatMap(canvas => {
    const context = canvas.getContext('2d');
    return context ? [{ canvas, context, arcs: [], nextArc: 0 }] : [];
  });
  let enabled = false;
  let frame = 0;
  let lastDraw = -Infinity;

  function paint(surface, color, now, ratio) {
    const { canvas, context } = surface;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const pixelsWide = Math.round(width * ratio);
    const pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
      surface.arcs = [];
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const center = width / 2;
    const core = canvas.parentElement.clientWidth / 2;
    context.fillStyle = color;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.globalAlpha = .78;
    drawFringe(context, center, core, height, -1);
    drawFringe(context, center, core, height, 1);

    surface.arcs = surface.arcs.filter(arc => now - arc.start < arc.life);
    if (now >= surface.nextArc) {
      const length = Math.min(height * .55, jitter(19, 58));
      surface.arcs.push({
        start: now, life: jitter(62, 130), length, y: jitter(length + 5, height),
        side: Math.random() < .5 ? -1 : 1, width: jitter(6, 14),
        shape: [0, .45, .23, 1, .49, jitter(.18, .65), 0],
      });
      surface.nextArc = now + jitter(42, 104);
    }
    for (const arc of surface.arcs) drawArc(context, arc, center, core, color, now);
  }

  function draw(now) {
    // The edge skips between shapes at 30 Hz instead of pulsing the whole blade.
    if (now - lastDraw >= 32) {
      lastDraw = now;
      const color = getComputedStyle(saber).getPropertyValue('--blade').trim();
      const ratio = Math.min(devicePixelRatio || 1, 2);
      for (const surface of surfaces) paint(surface, color, now, ratio);
    }
    frame = requestAnimationFrame(draw);
  }

  function sync() {
    if (enabled && !reducedMotion.matches && !document.hidden && surfaces.length) {
      if (!frame) frame = requestAnimationFrame(draw);
      return;
    }
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    lastDraw = -Infinity;
    for (const surface of surfaces) {
      surface.arcs = [];
      surface.nextArc = 0;
      surface.context.clearRect(0, 0, surface.canvas.width, surface.canvas.height);
    }
  }

  reducedMotion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  return {
    setActive(active) {
      enabled = active;
      sync();
    },
  };
}
