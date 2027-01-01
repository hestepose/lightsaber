export function createEffects(canvas, saber) {
  const context = canvas.getContext('2d');
  const blade = saber.querySelector('.blade');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let lastFrame;
  let time = 0;
  let until = 0;
  let trail = [];
  let sparks = [];
  let color;

  function point(at, style = getComputedStyle(saber)) {
    const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
    const [x, y] = style.transformOrigin.split(' ').map(parseFloat);
    const localX = blade.offsetLeft + blade.offsetWidth / 2 - x;
    const localY = blade.offsetTop + blade.offsetHeight * at - y;
    return [saber.offsetLeft + x + matrix.a * localX + matrix.c * localY,
      saber.offsetTop + y + matrix.b * localX + matrix.d * localY];
  }

  function draw(timestamp) {
    frame = 0;
    if (reduced.matches || !canvas.clientWidth) {
      clear();
      return;
    }
    // Keep at least a few visible frames when the browser throttles animation.
    time += lastFrame == null ? 0 : Math.min(40, timestamp - lastFrame);
    lastFrame = timestamp;
    const now = time;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      trail = [];
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width / ratio, height / ratio);

    if (now < until) {
      const style = getComputedStyle(saber);
      trail.push({ time: now, tip: point(.02, style), base: point(.98, style) });
    }
    trail = trail.filter(entry => now - entry.time < 105);
    for (let i = 1; i < trail.length; i++) {
      const before = trail[i - 1];
      const next = trail[i];
      context.globalAlpha = .3 * (1 - (now - next.time) / 105);
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(...before.base);
      context.lineTo(...before.tip);
      context.lineTo(...next.tip);
      context.lineTo(...next.base);
      context.fill();
    }

    sparks = sparks.filter(spark => now - spark.start < spark.life);
    for (const { x, y, dx, dy, start, life, warm } of sparks) {
      const time = (now - start) / 1000;
      context.globalAlpha = Math.max(0, 1 - time * 1000 / life);
      context.strokeStyle = warm ? '#ffb665' : '#fff3d0';
      context.lineWidth = warm ? 1 : 1.65;
      context.beginPath();
      context.moveTo(x + dx * time, y + dy * time + 240 * time ** 2);
      context.lineTo(x + dx * (time + .017), y + dy * (time + .017) + 240 * time ** 2);
      context.stroke();
    }
    context.globalAlpha = 1;
    if (now < until || trail.length || sparks.length) frame = requestAnimationFrame(draw);
    else lastFrame = undefined;
  }

  function schedule() {
    if (context && !frame && !reduced.matches) frame = requestAnimationFrame(draw);
  }

  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = undefined;
    time = 0;
    until = 0;
    trail = [];
    sparks = [];
    context?.clearRect(0, 0, canvas.width, canvas.height);
  }

  return {
    swing(bladeColor, duration) {
      color = bladeColor;
      until = time + duration;
      schedule();
    },
    clash(direction) {
      if (!context || reduced.matches) return;
      const [x, y] = point(.38);
      const start = time;
      sparks = Array.from({ length: 16 }, (_, i) => {
        const angle = (Math.random() - .5) * 1.85 + (direction < 0 ? Math.PI : 0);
        const speed = 105 + Math.random() * 200;
        return { x, y, start, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed,
          life: 150 + Math.random() * 150, warm: i % 3 !== 0 };
      });
      schedule();
    },
    clear,
  };
}
