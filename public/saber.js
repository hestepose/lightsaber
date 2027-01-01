import { createEffects } from './effects.js';
import { createMotionReader } from './motion.js';
import { preloadSound, setSound, soundClash, soundMovement } from './sound.js';
import { createScreenLock } from './wake.js';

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
const visual = createEffects($('effects'), saber);
const sensitivity = $('sensitivity');
const keepAwake = $('keep-awake');
const haptics = $('haptics');
const fontPicker = $('sound-font');
const fontCredits = $('font-credits');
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
let bladeColor;
fontPicker.value = recall('font') === 'teensy' ? 'teensy' : 'coda';
function updateFontCredits() {
  fontCredits.href = `./audio/${fontPicker.value}/CREDITS.txt`;
}
updateFontCredits();
fontPicker.addEventListener('change', () => {
  remember('font', fontPicker.value);
  updateFontCredits();
  if (!audible) return;
  if (active && !document.hidden) void setSound(true, undefined, fontPicker.value);
  else void preloadSound(fontPicker.value);
});
const sensitivityLevels = { low: .76, normal: 1, high: 1.35 };
sensitivity.value = Object.hasOwn(sensitivityLevels, recall('sensitivity')) ? recall('sensitivity') : 'normal';
keepAwake.checked = recall('wake') !== 'off';
haptics.checked = recall('haptics') !== 'off';
keepAwake.disabled = typeof navigator.wakeLock?.request !== 'function';
haptics.disabled = typeof navigator.vibrate !== 'function';
if (keepAwake.disabled) keepAwake.title = 'Not available in this browser';
if (haptics.disabled) haptics.title = 'Not available in this browser';
const updateWake = createScreenLock(keepAwake.disabled ? null : () => navigator.wakeLock.request('screen'),
  () => !document.hidden, locked => {
    keepAwake.dataset.locked = String(locked);
  });
sensitivity.addEventListener('change', () => remember('sensitivity', sensitivity.value));
keepAwake.addEventListener('change', () => {
  remember('wake', keepAwake.checked ? 'on' : 'off');
  void updateWake(active && keepAwake.checked);
});
haptics.addEventListener('change', () => {
  remember('haptics', haptics.checked ? 'on' : 'off');
  if (!haptics.checked && !haptics.disabled) navigator.vibrate(0);
});

function setPower(next, effect) {
  active = next;
  saber.classList.toggle('is-on', active);
  power.setAttribute('aria-pressed', String(active));
  clashButton.disabled = !active;
  if (!active) resetMovement();
  else reader.recenter();
  void setSound(active && audible && !document.hidden, effect, fontPicker.value);
  void updateWake(active && keepAwake.checked);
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
  void setSound(active && audible && !document.hidden, undefined, fontPicker.value);
});

function selectColor(selected) {
  bladeColor = selected.style.getPropertyValue('--swatch');
  root.style.setProperty('--blade', bladeColor);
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
let direction = 1;
let latestSource;
let latestSpeed = 0;
let lastDiagnostic = -Infinity;

function resetMovement() {
  clearTimeout(leanTimer);
  clearTimeout(motionWatch);
  saber.style.removeProperty('--lean');
  saber.style.removeProperty('--gesture');
  sparkAnimation?.cancel();
  visual.clear();
  reader = createMotionReader();
  manualUntil = -Infinity;
  lastClash = -Infinity;
  latestSpeed = 0;
  direction = 1;
  gesture = null;
  refreshDiagnostics();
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
  refreshDiagnostics();
}

function refreshDiagnostics() {
  if (!motionGuide.open) return;
  const state = motionButton.dataset.state;
  const names = { gyro: 'Gyroscope', orientation: 'Orientation', accelerometer: 'Accelerometer', touch: 'Touch' };
  const source = active && latestSource === 'touch' ? names.touch
    : state === 'live' ? (names[latestSource] ?? '—') : '—';
  if ($('motion-source').value !== source) $('motion-source').value = source;
  $('motion-strength').value = state === 'live' || latestSource === 'touch' ? latestSpeed : 0;
  const instructions = state === 'live' ? 'Swing or swipe. Hold the phone upright to recenter.'
    : state === 'blocked' ? 'Allow motion access in your browser’s site settings, then reload. Swipe still works.'
      : 'No sensor data yet. Try opening the page directly in your browser. Swipe still works.';
  if ($('motion-steps').textContent !== instructions) $('motion-steps').textContent = instructions;
}

function watchMotion() {
  clearTimeout(motionWatch);
  motionStatus(performance.now() - lastReading < 1400 ? 'live' : 'waiting');
  motionWatch = setTimeout(function check() {
    if (performance.now() - lastReading >= 1400) {
      motionStatus('missing');
      saber.style.removeProperty('--lean');
      latestSpeed = 0;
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
  if (sample.source) latestSource = sample.source;
  if (sample.speed != null) latestSpeed = sample.speed;
  if (motionButton.dataset.state !== 'live') motionStatus('live');
  if (motionGuide.open && lastReading - lastDiagnostic >= 90) {
    lastDiagnostic = lastReading;
    refreshDiagnostics();
  }
  if (!active) return;
  if (sample.tilt != null) saber.style.setProperty('--lean', `${sample.tilt.toFixed(1)}deg`);
  if (sample.direction) direction = sample.direction;
  if (sample.speed != null && lastReading >= manualUntil) {
    const strength = sample.speed * sensitivityLevels[sensitivity.value];
    soundMovement(strength, .095);
    if (strength > 75) visual.swing(bladeColor, 92);
  }
  if (sample.hit) triggerClash();
}

motionButton.addEventListener('click', async () => {
  await enableMotion();
  if (!motionGuide.open) motionGuide.showModal();
  refreshDiagnostics();
});
$('recenter').addEventListener('click', () => {
  reader.recenter();
  saber.style.removeProperty('--lean');
  motionGuide.close();
});

function triggerSwing(strength, gestureDirection) {
  if (!active || document.hidden) return;
  direction = gestureDirection;
  latestSource = 'touch';
  latestSpeed = strength;
  manualUntil = performance.now() + 210;
  clearTimeout(leanTimer);
  const angle = Math.min(22, 9 + strength / 24);
  saber.style.setProperty('--gesture', `${direction * angle}deg`);
  leanTimer = setTimeout(() => saber.style.removeProperty('--gesture'), 145);
  soundMovement(strength, .10);
  visual.swing(bladeColor, 170);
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
    visual.clash(direction);
    saber.style.setProperty('--gesture', `${direction * 6}deg`);
    clearTimeout(leanTimer);
    leanTimer = setTimeout(() => saber.style.removeProperty('--gesture'), 90);
  }
  if (haptics.checked && !haptics.disabled) navigator.vibrate(20);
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
if (audible) void preloadSound(fontPicker.value);
