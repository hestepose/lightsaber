import { createEffects } from './effects.js';
import { createFlickDetector, createMotionReader } from './motion.js?v=22';
import { createPlasma } from './plasma.js';
import { preloadSound, prepareSound, setSound, soundClash, soundMovement } from './sound.js';
import { createTorch } from './torch.js';
import { createScreenLock } from './wake.js';

const root = document.documentElement;
const $ = id => document.getElementById(id);
const app = document.querySelector('.app');
const saber = $('saber');
const stage = document.querySelector('.stage');
const power = $('power');
const sound = $('sound');
const clashButton = $('clash');
const motionButton = $('motion');
const motionGuide = $('motion-guide');
const enableMotionButton = $('enable-motion');
const flickIgnite = $('flick-ignite');
const ignitionHint = $('ignition-hint');
const armory = $('armory-guide');
const spark = $('spark');
const lightRim = $('light-rim');
const screenLight = $('screen-light');
const torchButton = $('torch');
const visual = createEffects($('effects'), saber);
const sensitivity = $('sensitivity');
const keepAwake = $('keep-awake');
const haptics = $('haptics');
const fontPicker = $('sound-font');
const fontCredits = $('font-credits');
const fullscreen = $('fullscreen');
const install = $('install');
const guide = $('install-guide');
const palette = document.querySelector('.palette');
const swatches = [...palette.querySelectorAll('[data-color]')];

document.addEventListener('contextmenu', event => {
  if (event.target.closest('.app, .sheet') && !event.target.closest('a, input, select')) event.preventDefault();
});

function remember(key, value) {
  try { localStorage.setItem(`saber-${key}`, value); } catch { /* Storage is optional. */ }
}

function recall(key) {
  try { return localStorage.getItem(`saber-${key}`); } catch { return null; }
}

let active = false;
let audible = recall('sound') !== 'off';
let bladeColor;
fontPicker.value = recall('font') === 'coda' ? 'coda' : 'teensy';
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

const media = navigator.mediaDevices;
const hasCameraAPI = typeof media?.getUserMedia === 'function';
torchButton.hidden = $('torch-status').hidden = !hasCameraAPI;
let torchState = 'off';
const torch = createTorch(media, state => {
  torchState = state;
  torchButton.setAttribute('aria-pressed', String(state === 'on'));
  torchButton.textContent = state === 'pending' ? 'Cancel LED request' : 'Rear LED';
  $('torch-status').textContent = {
    off: active ? 'Needs camera permission. No video is recorded or shared.'
      : 'Ignite the blade to use the rear LED.',
    pending: 'Waiting for rear camera access.',
    on: 'On until you retract the blade or leave the app.',
    blocked: 'Camera access was not granted.',
    unavailable: 'LED control is unavailable on this device.',
    interrupted: 'The rear LED could not stay on.',
  }[state];
});
torchButton.addEventListener('click', () => {
  if (!active || document.hidden || !hasCameraAPI) return;
  if (torchState === 'on' || torchState === 'pending') torch.stop();
  else void torch.start();
});

const reducedEffects = matchMedia('(prefers-reduced-motion: reduce)');
const plasma = createPlasma(saber, reducedEffects);
let glowAnimation;
let lastGlow = -Infinity;
screenLight.checked = recall('screen-light') !== 'off';
function updateScreenLight() {
  app.classList.toggle('has-blade-light', active && screenLight.checked);
  if (!active || !screenLight.checked || reducedEffects.matches) glowAnimation?.cancel();
}
screenLight.addEventListener('change', () => {
  remember('screen-light', screenLight.checked ? 'on' : 'off');
  updateScreenLight();
});
reducedEffects.addEventListener('change', updateScreenLight);

function pulseLight(kind, strength = 0) {
  if (!active || !screenLight.checked || reducedEffects.matches) return;
  const now = performance.now();
  if (kind === 'swing' && now - lastGlow < 280) return;
  lastGlow = now;
  const opacity = kind === 'clash' ? .27 : kind === 'ignite' ? .22
    : Math.min(.18, .06 + strength / 2700);
  lightRim.style.setProperty('--rim-color', kind === 'clash'
    ? 'color-mix(in srgb, var(--blade) 55%, #f8bd72)' : 'var(--blade)');
  glowAnimation?.cancel();
  glowAnimation = lightRim.animate([
    { opacity: 0 },
    { opacity, offset: kind === 'clash' ? .16 : .28 },
    { opacity: 0 },
  ], { duration: kind === 'swing' ? 310 : 390, easing: 'ease-out' });
}

function setPower(next, effect) {
  root.classList.remove('has-launch-blade');
  active = next;
  flick.reset();
  if (!active) flickCooldown = performance.now() + 650;
  saber.classList.toggle('is-on', active);
  plasma.setActive(active && crackedKyber.checked);
  power.setAttribute('aria-pressed', String(active));
  clashButton.disabled = !active;
  if (!active) {
    resetMovement();
    if (sensing && flickIgnite.checked && !document.hidden) watchMotion();
  } else reader = createMotionReader();
  updateScreenLight();
  if (effect === 'ignite') pulseLight('ignite');
  if (hasCameraAPI) {
    torchButton.disabled = !active;
    torch.stop();
  }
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
  if (audible && !active && flickIgnite.checked) void prepareSound(fontPicker.value);
  void setSound(active && audible && !document.hidden, undefined, fontPicker.value);
});

let selectedColorIndex;
const swatchSlides = new Map();
const swatchCount = swatches.length;
const outerSlot = Math.floor(swatchCount / 2);
const swatchTransform = slot => `translateX(${slot * 100 - 50}%)`;

function slideSwatch(swatch, from, to, opacity) {
  const end = to + swatchCount * Math.round((from - to) / swatchCount);
  const frames = [{ transform: swatchTransform(from), opacity, offset: 0 }];
  if (end !== to) {
    // Hide the swap where the crystal crosses the clipped edge of the rail.
    const edge = Math.sign(end) * swatchCount / 2;
    const offset = Math.max(0, Math.min(1, (edge - from) / (end - from)));
    frames.push({ transform: swatchTransform(edge), opacity: 0, offset },
      { transform: swatchTransform(-edge), opacity: 0, offset });
  }
  frames.push({ transform: swatchTransform(to), opacity: 1, offset: 1 });
  const slide = swatch.animate(frames, { duration: 290, easing: 'cubic-bezier(.2,.68,.27,1)' });
  swatchSlides.set(swatch, slide);
  slide.onfinish = () => { if (swatchSlides.get(swatch) === slide) swatchSlides.delete(swatch); };
}

function selectColor(index, animate = false) {
  if (index === selectedColorIndex) return;
  const selected = swatches[index];
  const rail = animate && !reducedEffects.matches ? palette.getBoundingClientRect() : null;
  const start = rail?.width ? swatches.map(swatch => {
    const { x, width } = swatch.getBoundingClientRect();
    return { slot: (x + width / 2 - rail.x - rail.width / 2) / width, opacity: getComputedStyle(swatch).opacity };
  }) : null;

  selectedColorIndex = index;
  bladeColor = selected.style.getPropertyValue('--swatch');
  root.style.setProperty('--blade', bladeColor);
  $('crystal-name').textContent = selected.getAttribute('aria-label');
  swatches.forEach((swatch, position) => {
    const slot = (position - index + swatchCount + outerSlot) % swatchCount - outerSlot;
    swatchSlides.get(swatch)?.cancel();
    swatchSlides.delete(swatch);
    swatch.style.setProperty('--slot', slot);
    swatch.setAttribute('aria-pressed', String(swatch === selected));
    swatch.tabIndex = swatch === selected ? 0 : -1;
    if (start) slideSwatch(swatch, start[position].slot, slot, start[position].opacity);
  });
}

selectColor(Math.max(0, swatches.findIndex(button => button.dataset.color === recall('color'))));
function chooseCrystal(index) {
  selectColor(index, true);
  remember('color', swatches[index].dataset.color);
}
swatches.forEach((swatch, index) => swatch.addEventListener('click', () => {
  chooseCrystal(index);
  if (palette.contains(document.activeElement)) swatch.focus({ preventScroll: true });
}));
palette.addEventListener('keydown', event => {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  chooseCrystal((selectedColorIndex + swatchCount + step) % swatchCount);
  swatches[selectedColorIndex].focus({ preventScroll: true });
});
reducedEffects.addEventListener('change', () => {
  if (!reducedEffects.matches) return;
  for (const slide of swatchSlides.values()) slide.cancel();
  swatchSlides.clear();
});

const hilts = [...armory.querySelectorAll('button[data-hilt]')];
function selectHilt(selected) {
  saber.dataset.hilt = selected.dataset.hilt;
  $('hilt-art').src = selected.querySelector('img').getAttribute('src');
  for (const option of hilts) option.setAttribute('aria-pressed', String(option === selected));
}
selectHilt(hilts.find(option => option.dataset.hilt === recall('hilt')) ?? hilts[0]);
for (const option of hilts) {
  option.addEventListener('click', () => {
    selectHilt(option);
    remember('hilt', option.dataset.hilt);
  });
}
$('armory').addEventListener('click', () => armory.showModal());

const crackedKyber = $('cracked-kyber');
crackedKyber.checked = recall('cracked-kyber') === 'on';
saber.classList.toggle('is-cracked', crackedKyber.checked);
crackedKyber.addEventListener('change', () => {
  saber.classList.toggle('is-cracked', crackedKyber.checked);
  plasma.setActive(active && crackedKyber.checked);
  remember('cracked-kyber', crackedKyber.checked ? 'on' : 'off');
});

let reader = createMotionReader();
let sensing = false;
let requesting;
let lastReading = -Infinity;
let motionWatch;
let manualUntil = -Infinity;
let lastClash = -Infinity;
let gestureTimer;
let gesture;
let sparkAnimation;
let direction = 1;
let latestSource;
let latestSpeed = 0;
let lastDiagnostic = -Infinity;
const flick = createFlickDetector();
let flickCooldown = -Infinity;
let sensorFeedbackAfter = -Infinity;
flickIgnite.checked = recall('flick-ignite') === 'on';

function armFlick() {
  flick.reset();
  if (flickIgnite.checked && audible) void prepareSound(fontPicker.value);
  void enableMotion();
}

flickIgnite.addEventListener('change', () => {
  remember('flick-ignite', flickIgnite.checked ? 'on' : 'off');
  flick.reset();
  updateIgnitionHint();
  if (flickIgnite.checked) armFlick();
});

function updateIgnitionHint() {
  ignitionHint.textContent = flickIgnite.checked && motionButton.dataset.state === 'live'
    ? 'Flick or tap to ignite' : 'Tap to ignite';
}

function resetMovement() {
  clearTimeout(gestureTimer);
  clearTimeout(motionWatch);
  saber.style.removeProperty('--gesture');
  sparkAnimation?.cancel();
  visual.clear();
  reader = createMotionReader();
  manualUntil = -Infinity;
  sensorFeedbackAfter = -Infinity;
  lastClash = -Infinity;
  latestSpeed = 0;
  direction = 1;
  gesture = null;
  refreshDiagnostics();
}

const motionStates = {
  idle: ['Enable motion', 'Use your phone’s sensors for swing feedback.'],
  requesting: ['Requesting access', 'Allow access in the browser prompt.'],
  waiting: ['Waiting for sensors', 'Move your phone to check the connection.'],
  live: ['Motion enabled', 'The blade stays fixed as you swing the phone.'],
  blocked: ['Retry motion', 'Check motion permission in your browser settings.'],
  missing: ['Retry motion', 'No sensor data. You can still swipe to swing.'],
};
function motionStatus(state) {
  motionButton.dataset.state = state;
  motionButton.title = `Settings: ${motionStates[state][0]}`;
  updateIgnitionHint();
  refreshDiagnostics();
}

function refreshDiagnostics() {
  if (!motionGuide.open) return;
  const state = motionButton.dataset.state;
  const [action, instructions] = motionStates[state];
  if (enableMotionButton.dataset.state !== state) {
    enableMotionButton.dataset.state = state;
    enableMotionButton.textContent = action;
    enableMotionButton.setAttribute('aria-disabled', String(['requesting', 'waiting', 'live'].includes(state)));
  }
  const names = { gyro: 'Gyroscope', orientation: 'Orientation', accelerometer: 'Accelerometer', touch: 'Touch' };
  const source = active && latestSource === 'touch' ? names.touch
    : state === 'live' ? (names[latestSource] ?? '—') : '—';
  if ($('motion-source').value !== source) $('motion-source').value = source;
  $('motion-strength').value = state === 'live' || latestSource === 'touch' ? latestSpeed : 0;
  if ($('motion-steps').textContent !== instructions) $('motion-steps').textContent = instructions;
}

function watchMotion() {
  clearTimeout(motionWatch);
  motionStatus(performance.now() - lastReading < 1400 ? 'live' : 'waiting');
  motionWatch = setTimeout(function check() {
    if (performance.now() - lastReading >= 1400) {
      motionStatus('missing');
      latestSpeed = 0;
    }
    if (active || flickIgnite.checked) motionWatch = setTimeout(check, 1500);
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
      motionStatus('requesting');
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
  function read(method, event) {
    const now = performance.now();
    if (document.hidden || now < sensorFeedbackAfter) return;
    acceptMotion(reader[method](event, now), now);
  }
  window.addEventListener('devicemotion', event => read('motion', event));
  window.addEventListener('deviceorientation', event => read('orientation', event));
  watchMotion();
}

function acceptMotion(sample, now) {
  if (!sample) return;
  lastReading = now;
  if (sample.source) latestSource = sample.source;
  if (sample.speed != null) latestSpeed = sample.speed;
  if (motionButton.dataset.state !== 'live') motionStatus('live');
  if (motionGuide.open && lastReading - lastDiagnostic >= 90) {
    lastDiagnostic = lastReading;
    refreshDiagnostics();
  }
  if (!active) {
    if (!flickIgnite.checked) return;
    if (now < flickCooldown || motionGuide.open || armory.open || guide.open) {
      flick.reset();
    } else if (flick.sample(sample, now) && getComputedStyle(app).visibility !== 'hidden') {
      sensorFeedbackAfter = now + 420;
      setPower(true, 'ignite');
    }
    return;
  }
  if (sample.direction) direction = sample.direction;
  if (sample.speed != null && lastReading >= manualUntil) {
    const strength = sample.speed * sensitivityLevels[sensitivity.value];
    soundMovement(strength, .095);
    if (strength > 135) pulseLight('swing', strength);
  }
  if (sample.hit) triggerClash();
}

motionButton.addEventListener('click', () => {
  motionGuide.showModal();
  refreshDiagnostics();
});
enableMotionButton.addEventListener('click', () => {
  if (enableMotionButton.getAttribute('aria-disabled') !== 'true') armFlick();
});
for (const dialog of [motionGuide, armory, guide]) dialog.addEventListener('close', () => flick.reset());

function triggerSwing(strength, gestureDirection) {
  if (!active || document.hidden) return;
  direction = gestureDirection;
  latestSource = 'touch';
  latestSpeed = strength;
  manualUntil = performance.now() + 210;
  clearTimeout(gestureTimer);
  const angle = Math.min(22, 9 + strength / 24);
  saber.style.setProperty('--gesture', `${direction * angle}deg`);
  gestureTimer = setTimeout(() => saber.style.removeProperty('--gesture'), 145);
  soundMovement(strength, .10);
  visual.swing(bladeColor, 170);
  pulseLight('swing', strength);
}

function triggerClash() {
  const now = performance.now();
  if (!active || document.hidden || now - lastClash < 380) return;
  lastClash = now;
  manualUntil = now + 150;
  sparkAnimation?.cancel();
  const reduced = reducedEffects.matches;
  sparkAnimation = spark.animate([
    { opacity: .94, transform: 'scale(.7)' },
    { opacity: 0, transform: reduced ? 'scale(.7)' : 'scale(1.6)' },
  ], { duration: 180, easing: 'ease-out' });
  if (!reduced) visual.clash(direction);
  if (haptics.checked && !haptics.disabled) navigator.vibrate(55);
  pulseLight('clash');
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
  flick.reset();
  flickCooldown = performance.now() + 650;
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
  const appMode = standalone.matches || navigator.standalone === true;
  install.disabled = appMode || installed;
  install.textContent = install.disabled ? 'App installed' : 'Install app';
  fullscreen.hidden = appMode;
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
