const root = document.documentElement;
const $ = id => document.getElementById(id);
const saber = $('saber');
const stage = document.querySelector('.stage');
const power = $('power');
const sound = $('sound');
const swingButton = $('swing');
const fullscreen = $('fullscreen');
const install = $('install');
const guide = $('install-guide');
const swatches = [...document.querySelectorAll('[data-color]')];

function remember(key, value) {
  try { localStorage.setItem(`saber-${key}`, value); } catch { /* Storage is optional. */ }
}

function recall(key) {
  try { return localStorage.getItem(`saber-${key}`); } catch { return null; }
}

let active = false;
let audible = recall('sound') !== 'off';
let context;
let mixer;
let clips;
let hum;
let soundRevision = 0;
const playing = new Set();

const audioFiles = {
  ignite: 'ignite.mp3',
  hum: 'hum.wav',
  fast: 'swing-fast.mp3',
  heavy: 'swing-heavy.mp3',
  retract: 'retract.mp3',
};

async function unlockAudio() {
  try {
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return null;
      context = new Audio();
      mixer = context.createGain();
      mixer.gain.value = .65;
      mixer.connect(context.destination);
    }
    if (context.state !== 'running') await context.resume();
    clips ??= Promise.all(Object.entries(audioFiles).map(async ([name, file]) => {
      try {
        const response = await fetch(new URL(`./audio/${file}`, import.meta.url));
        if (!response.ok) throw new Error('Audio unavailable');
        return [name, await context.decodeAudioData(await response.arrayBuffer())];
      } catch {
        return [name, null];
      }
    })).then(Object.fromEntries);
    const pending = clips;
    const buffers = await pending;
    if (clips === pending && Object.values(buffers).some(buffer => !buffer)) clips = null;
    return buffers;
  } catch {
    return null;
  }
}

function play(buffer, { level = 1, loop = false, rate = 1 } = {}) {
  if (!buffer || context.state !== 'running') return null;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  source.loop = loop;
  source.playbackRate.value = rate;
  gain.gain.value = level;
  source.connect(gain);
  gain.connect(mixer);
  playing.add(source);
  source.onended = () => {
    playing.delete(source);
    source.disconnect();
    gain.disconnect();
  };
  source.start();
  return { source, gain };
}

function stopAudio() {
  soundRevision++;
  hum = null;
  for (const source of playing) source.stop();
  playing.clear();
}

async function updateAudio(effect) {
  stopAudio();
  if (!audible || document.hidden) return;
  const revision = soundRevision;
  const buffers = await unlockAudio();
  if (!buffers || revision !== soundRevision || document.hidden) return;
  if (effect) play(buffers[effect], { level: .8 });
  if (active) hum = play(buffers.hum, { level: .48, loop: true });
}

function setPower(next, effect) {
  active = next;
  saber.classList.toggle('is-on', active);
  power.setAttribute('aria-pressed', String(active));
  swingButton.disabled = !active;
  if (!active) resetSwing();
  void updateAudio(effect);
}

power.addEventListener('click', () => {
  const ignite = !active;
  setPower(ignite, ignite ? 'ignite' : 'retract');
  if (ignite) enableMotion();
});

function updateSoundButton() {
  sound.setAttribute('aria-pressed', String(audible));
  sound.title = audible ? 'Mute sound' : 'Enable sound';
}

updateSoundButton();
sound.addEventListener('click', () => {
  audible = !audible;
  remember('sound', audible ? 'on' : 'off');
  updateSoundButton();
  void updateAudio();
});

function selectColor(selected) {
  root.style.setProperty('--blade', selected.style.getPropertyValue('--swatch'));
  for (const swatch of swatches) swatch.setAttribute('aria-pressed', String(swatch === selected));
}

selectColor(swatches.find(button => button.dataset.color === recall('color')) ?? swatches[0]);
for (const swatch of swatches) {
  swatch.addEventListener('click', () => {
    selectColor(swatch);
    remember('color', swatch.dataset.color);
  });
}

let motionState = 'idle';
let speed = 0;
let armed = true;
let lastSwing = -Infinity;
let leanTimer;
let gesture;

function resetSwing() {
  clearTimeout(leanTimer);
  saber.style.removeProperty('--lean');
  speed = 0;
  armed = true;
  lastSwing = -Infinity;
  gesture = null;
}

function enableMotion() {
  const Motion = window.DeviceMotionEvent;
  if (motionState !== 'idle' || !Motion) return;
  const listen = () => {
    motionState = 'enabled';
    window.addEventListener('devicemotion', onMotion);
  };
  if (typeof Motion.requestPermission !== 'function') {
    listen();
    return;
  }
  motionState = 'pending';
  try {
    Motion.requestPermission().then(result => {
      if (result === 'granted') listen();
      else motionState = 'unavailable';
    }).catch(() => { motionState = 'idle'; });
  } catch {
    motionState = 'idle';
  }
}

function onMotion({ rotationRate, acceleration }) {
  if (!active || document.hidden) return;
  const rotation = [rotationRate?.alpha, rotationRate?.beta, rotationRate?.gamma];
  const linear = [acceleration?.x, acceleration?.y, acceleration?.z];
  const magnitude = rotation.some(Number.isFinite)
    ? Math.hypot(...rotation.map(value => Number.isFinite(value) ? value : 0))
    : Math.hypot(...linear.map(value => Number.isFinite(value) ? value : 0)) * 18;
  speed += (magnitude - speed) * .45;
  if (hum && context.state === 'running') {
    hum.source.playbackRate.setTargetAtTime(1 + Math.min(speed / 800, .23), context.currentTime, .045);
  }
  if (speed < 68) armed = true;
  if (speed > 140 && armed && triggerSwing(speed, Math.sign(rotation[2] || linear[0] || 1))) {
    armed = false;
  }
}

function triggerSwing(strength, direction) {
  const now = performance.now();
  if (!active || document.hidden || now - lastSwing < 180) return false;
  lastSwing = now;
  clearTimeout(leanTimer);
  const angle = Math.min(20, 9 + strength / 24);
  saber.style.setProperty('--lean', `${direction * angle}deg`);
  leanTimer = setTimeout(() => saber.style.removeProperty('--lean'), 145);
  const revision = soundRevision;
  if (audible && clips) {
    void clips.then(buffers => {
      if (revision !== soundRevision || !active || !audible || document.hidden) return;
      play(strength >= 270 ? buffers.heavy : buffers.fast, { level: .68 });
    });
  }
  return true;
}

stage.addEventListener('pointerdown', event => {
  if (!active || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
  stage.setPointerCapture(event.pointerId);
});

stage.addEventListener('pointermove', event => {
  if (gesture?.id !== event.pointerId) return;
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  if (Math.hypot(dx, dy) < 32) return;
  const strength = Math.min(500, 1000 * Math.hypot(dx, dy) / Math.max(60, performance.now() - gesture.time));
  triggerSwing(strength, Math.sign(dx || -dy));
  gesture = null;
});

for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stage.addEventListener(eventName, event => {
    if (gesture?.id === event.pointerId) gesture = null;
  });
}
swingButton.addEventListener('click', () => triggerSwing(220, 1));

function rest() {
  if (active) setPower(false);
  else stopAudio();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) rest(); });
window.addEventListener('pagehide', rest);

const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const enterFullscreen = root.requestFullscreen || root.webkitRequestFullscreen;
const exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
const supportsFullscreen = () => Boolean(enterFullscreen && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled));
const standalone = matchMedia('(display-mode: standalone)');
let installPrompt;
let installed = false;

function updateDisplayControls() {
  const appMode = standalone.matches || navigator.standalone === true || installed;
  install.hidden = appMode;
  fullscreen.hidden = Boolean(appMode && !supportsFullscreen());
  root.classList.toggle('is-fullscreen', Boolean(fullscreenElement()));
  const label = fullscreenElement() ? 'Exit fullscreen' : supportsFullscreen() ? 'Enter fullscreen' : 'Fullscreen options';
  fullscreen.setAttribute('aria-label', label);
  fullscreen.title = label;
}

async function showInstall() {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      return;
    } catch { /* Use the browser menu instructions instead. */ }
  }
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('install-steps').textContent = appleMobile
    ? 'In Safari, tap Share, then Add to Home Screen. If shown, leave Open as Web App on, then tap Add.'
    : 'Open your browser menu and choose Install app or Add to Home screen.';
  if (!guide.open) guide.showModal();
}

fullscreen.addEventListener('click', async () => {
  try {
    if (fullscreenElement()) await exitFullscreen?.call(document);
    else if (supportsFullscreen()) await enterFullscreen.call(root);
    else await showInstall();
  } catch {
    await showInstall();
  }
});
install.addEventListener('click', showInstall);
for (const eventName of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(eventName, updateDisplayControls);
}
standalone.addEventListener('change', updateDisplayControls);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  installPrompt = null;
  updateDisplayControls();
});
updateDisplayControls();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* Online play is still available. */ });
}
