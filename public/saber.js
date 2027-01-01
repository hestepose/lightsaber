import { createMotionReader } from './motion.js';
import { preloadSound, setSound, soundClash, soundMovement } from './sound.js';

const root = document.documentElement;
const $ = id => document.getElementById(id);
const saber = $('saber');
const stage = document.querySelector('.stage');
const power = $('power');
const sound = $('sound');
const clashButton = $('clash');
const motionButton = $('motion');
const motionGuide = $('motion-guide');
const spark = $('spark');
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

function setPower(next, effect) {
  active = next;
  saber.classList.toggle('is-on', active);
  power.setAttribute('aria-pressed', String(active));
  clashButton.disabled = !active;
  if (!active) resetMovement();
  void setSound(active && audible && !document.hidden, effect);
}

power.addEventListener('click', () => {
  const ignite = !active;
  setPower(ignite, ignite ? 'ignite' : 'retract');
  if (ignite) void enableMotion();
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
  void setSound(active && audible && !document.hidden);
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

let reader = createMotionReader();
let sensing = false;
let requesting;
let lastReading = -Infinity;
let motionWatch;
let manualUntil = -Infinity;
let lastClash = -Infinity;
let leanTimer;
let gesture;
let sparkAnimation;

function resetMovement() {
  clearTimeout(leanTimer);
  clearTimeout(motionWatch);
  saber.style.removeProperty('--lean');
  saber.style.removeProperty('--gesture');
  sparkAnimation?.cancel();
  reader = createMotionReader();
  manualUntil = -Infinity;
  lastClash = -Infinity;
  gesture = null;
}

const motionLabels = {
  idle: 'Motion controls',
  waiting: 'Waiting for motion data',
  live: 'Motion connected',
  blocked: 'Motion blocked',
  missing: 'No motion data',
};
function motionStatus(state) {
  motionButton.dataset.state = state;
  motionButton.title = motionLabels[state];
  motionButton.setAttribute('aria-label', motionLabels[state]);
}

function watchMotion() {
  clearTimeout(motionWatch);
  motionStatus(performance.now() - lastReading < 1400 ? 'live' : 'waiting');
  motionWatch = setTimeout(function check() {
    if (performance.now() - lastReading >= 1400) {
      motionStatus('missing');
      saber.style.removeProperty('--lean');
    }
    if (active) motionWatch = setTimeout(check, 1500);
  }, 1500);
}

async function enableMotion() {
  if (requesting) return requesting;
  if (!sensing) {
    const Motion = window.DeviceMotionEvent;
    const Orientation = window.DeviceOrientationEvent;
    if (!isSecureContext || (!Motion && !Orientation)) {
      motionStatus('missing');
      return;
    }
    const api = typeof Motion?.requestPermission === 'function' ? Motion
      : typeof Orientation?.requestPermission === 'function' ? Orientation : null;
    if (api) {
      requesting = (async () => {
        try {
          if (await api.requestPermission() !== 'granted') {
            motionStatus('blocked');
            return;
          }
          connectMotion();
        } catch {
          motionStatus('blocked');
        }
      })();
      await requesting;
      requesting = null;
      return;
    }
    connectMotion();
  } else {
    watchMotion();
  }
}

function connectMotion() {
  sensing = true;
  window.addEventListener('devicemotion', event => acceptMotion(reader.motion(event, performance.now())));
  window.addEventListener('deviceorientation', event => acceptMotion(reader.orientation(event, performance.now())));
  watchMotion();
}

function acceptMotion(sample) {
  if (!sample || document.hidden) return;
  lastReading = performance.now();
  if (motionButton.dataset.state !== 'live') motionStatus('live');
  if (!active) return;
  if (sample.tilt != null) saber.style.setProperty('--lean', `${sample.tilt.toFixed(1)}deg`);
  if (sample.speed != null && lastReading >= manualUntil) soundMovement(sample.speed, .095);
  if (sample.hit) triggerClash();
}

motionButton.addEventListener('click', async () => {
  await enableMotion();
  const state = motionButton.dataset.state;
  $('motion-steps').textContent = state === 'live' ? 'Motion is connected. Swing or swipe.'
    : state === 'blocked' ? 'Allow motion access in your browser’s site settings, then reload. You can still swipe to swing.'
      : 'No sensor data yet. Open this page directly in your browser. You can still swipe to swing.';
  if (!motionGuide.open) motionGuide.showModal();
});

function triggerSwing(strength, direction) {
  if (!active || document.hidden) return;
  manualUntil = performance.now() + 210;
  clearTimeout(leanTimer);
  const angle = Math.min(22, 9 + strength / 24);
  saber.style.setProperty('--gesture', `${direction * angle}deg`);
  leanTimer = setTimeout(() => saber.style.removeProperty('--gesture'), 145);
  soundMovement(strength, .10);
}

function triggerClash() {
  const now = performance.now();
  if (!active || document.hidden || now - lastClash < 380) return;
  lastClash = now;
  manualUntil = now + 150;
  sparkAnimation?.cancel();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  sparkAnimation = spark.animate([
    { opacity: .94, transform: 'scale(.7)' },
    { opacity: 0, transform: reduced ? 'scale(.7)' : 'scale(1.6)' },
  ], { duration: 180, easing: 'ease-out' });
  if (!reduced) {
    saber.style.setProperty('--gesture', '6deg');
    clearTimeout(leanTimer);
    leanTimer = setTimeout(() => saber.style.removeProperty('--gesture'), 90);
  }
  navigator.vibrate?.(20);
  void soundClash();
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

stage.addEventListener('pointerup', event => {
  if (gesture?.id !== event.pointerId) return;
  if (performance.now() - gesture.time < 340
    && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 20) triggerClash();
  gesture = null;
});
for (const eventName of ['pointercancel', 'lostpointercapture']) {
  stage.addEventListener(eventName, event => {
    if (gesture?.id === event.pointerId) gesture = null;
  });
}
clashButton.addEventListener('click', triggerClash);

function rest() {
  if (active) setPower(false);
  else void setSound(false);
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
if (audible) void preloadSound();
