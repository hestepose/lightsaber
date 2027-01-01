const assets = ['motor.wav', 'strike.mp3'];
let loading;
let context;
let master;
let buffers;
let blade;
let revision = 0;
const effects = new Set();

export function preloadSound() {
  loading ??= Promise.all(assets.map(async file => {
    const response = await fetch(new URL(`./audio/${file}`, import.meta.url));
    if (!response.ok) throw new Error('Saber sample unavailable');
    return response.arrayBuffer();
  })).catch(() => {
    loading = null;
    return null;
  });
  return loading;
}

async function unlock() {
  if (!context) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    context = new Audio();
    master = context.createDynamicsCompressor();
    master.threshold.value = -14;
    master.ratio.value = 5;
    master.attack.value = .003;
    master.release.value = .1;
    master.connect(context.destination);
  }
  if (context.state !== 'running') await context.resume();
  buffers ??= (async () => {
    const raw = await preloadSound();
    if (!raw) return null;
    return Promise.all(raw.map(sample => context.decodeAudioData(sample.slice(0))));
  })().catch(() => null);
  const decoded = await buffers;
  if (!decoded) buffers = null;
  return decoded;
}

function source(buffer, loop = false) {
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.loop = loop;
  return node;
}

function volume(level) {
  const node = context.createGain();
  node.gain.value = level;
  return node;
}

function filter(type, frequency, q = .65) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

function airflow() {
  const duration = Math.floor(context.sampleRate * 1.4);
  const buffer = context.createBuffer(1, duration, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < duration; i++) channel[i] = Math.random() * 2 - 1;
  return buffer;
}

function hold(parameter, now) {
  if (typeof parameter.cancelAndHoldAtTime === 'function') {
    parameter.cancelAndHoldAtTime(now);
    return;
  }
  const value = parameter.value;
  parameter.cancelScheduledValues(now);
  parameter.setValueAtTime(value, now);
}

function startBlade(motorBuffer, ignite) {
  const now = context.currentTime;
  const motor = source(motorBuffer, true);
  const air = source(airflow(), true);
  const tone = filter('lowpass', ignite ? 2800 : 620);
  const airBand = filter('bandpass', ignite ? 2200 : 900);
  const bedGain = volume(ignite ? .06 : .32);
  const airGain = volume(ignite ? .31 : 0);
  const output = volume(0);

  motor.connect(tone).connect(bedGain).connect(output);
  air.connect(airBand).connect(airGain).connect(output);
  output.connect(master);
  output.gain.linearRampToValueAtTime(1, now + .022);
  if (ignite) {
    motor.playbackRate.setValueAtTime(.68, now);
    motor.playbackRate.exponentialRampToValueAtTime(1, now + .22);
    tone.frequency.exponentialRampToValueAtTime(620, now + .25);
    bedGain.gain.linearRampToValueAtTime(.39, now + .08);
    bedGain.gain.linearRampToValueAtTime(.32, now + .31);
    airBand.frequency.exponentialRampToValueAtTime(780, now + .24);
    airGain.gain.linearRampToValueAtTime(0, now + .28);
  }
  motor.start();
  air.start();
  return { motor, air, airBand, airGain, bedGain, tone, output, ready: now + (ignite ? .32 : 0) };
}

function releaseBlade(retract) {
  const running = blade;
  if (!running) return;
  blade = null;
  const now = context.currentTime;
  const tail = retract ? .24 : .018;
  hold(running.output.gain, now);
  running.output.gain.linearRampToValueAtTime(0, now + tail);
  if (retract) {
    hold(running.motor.playbackRate, now);
    running.motor.playbackRate.exponentialRampToValueAtTime(.53, now + tail);
    hold(running.airGain.gain, now);
    running.airGain.gain.linearRampToValueAtTime(.24, now + .03);
    running.airGain.gain.linearRampToValueAtTime(0, now + tail);
  }
  running.air.onended = () => running.output.disconnect();
  running.motor.stop(now + tail);
  running.air.stop(now + tail);
}

function transient(buffer, level, rate, cutoff) {
  const playback = source(buffer);
  const tone = filter('lowpass', cutoff);
  const gain = volume(level);
  playback.playbackRate.value = rate;
  playback.connect(tone).connect(gain).connect(master);
  effects.add(playback);
  playback.onended = () => {
    effects.delete(playback);
    gain.disconnect();
  };
  playback.start();
}

export async function setSound(enabled, effect) {
  const request = ++revision;
  if (!enabled) {
    releaseBlade(effect === 'retract');
    for (const playback of effects) playback.stop();
    effects.clear();
    return;
  }
  try {
    const decoded = await unlock();
    if (!decoded || request !== revision) return;
    const [motor, strike] = decoded;
    blade ??= startBlade(motor, effect === 'ignite');
    if (effect === 'ignite') transient(strike, .17, .76, 2700);
  } catch { /* Visual and motion controls do not depend on audio. */ }
}

export function soundMovement(speed, tail = 0) {
  const running = blade;
  if (!running || context.state !== 'running') return;
  const now = context.currentTime;
  if (now < running.ready) return;
  const amount = Math.min(1, Math.max(0, (speed - 10) / 270));
  const rate = 1 + amount * .32;
  const cutoff = 620 + amount * 1700;
  const level = .32 + amount * .42;
  const wind = amount * .62;
  for (const [parameter, value, idle] of [
    [running.motor.playbackRate, rate, 1],
    [running.tone.frequency, cutoff, 620],
    [running.bedGain.gain, level, .32],
    [running.airBand.frequency, 750 + amount * 1550, 750],
    [running.airGain.gain, wind, 0],
  ]) {
    hold(parameter, now);
    parameter.setTargetAtTime(value, now, .025);
    if (tail) parameter.setTargetAtTime(idle, now + tail, .062);
  }
}

export async function soundClash() {
  if (!blade) return;
  const running = blade;
  const decoded = await buffers;
  if (!decoded || blade !== running || context.state !== 'running') return;
  transient(decoded[1], .8, .93 + Math.random() * .14, 6800);
  soundMovement(400, .075);
}
