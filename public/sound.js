const assets = {
  hum: 'hum.wav',
  low: 'swing-low.wav',
  high: 'swing-high.wav',
  ignite: 'ignite.mp3',
  retract: 'retract.mp3',
  clash1: 'clash-1.mp3',
  clash2: 'clash-2.mp3',
  clash3: 'clash-3.mp3',
};
const clashes = ['clash1', 'clash2', 'clash3'];
const loading = new Map();
const buffers = new Map();
let context;
let master;
let blade;
let revision = 0;
let lastStrike = -1;
const effects = new Set();

export function preloadSound(font) {
  if (!loading.has(font)) {
    loading.set(font, Promise.all(Object.entries(assets).map(async ([name, file]) => {
      const response = await fetch(new URL(`./audio/${font}/${file}`, import.meta.url));
      if (!response.ok) throw new Error('Saber sample unavailable');
      return [name, await response.arrayBuffer()];
    })).catch(() => {
      loading.delete(font);
      return null;
    }));
  }
  return loading.get(font);
}

async function unlock(font) {
  if (!context) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return null;
    context = new Audio();
    master = context.createDynamicsCompressor();
    master.threshold.value = -14;
    master.ratio.value = 5;
    master.attack.value = .003;
    master.release.value = .12;
    master.connect(context.destination);
  }
  if (context.state !== 'running') await context.resume();
  if (!buffers.has(font)) {
    buffers.set(font, (async () => {
      const raw = await preloadSound(font);
      if (!raw) return null;
      const decoded = await Promise.all(raw.map(async ([name, sample]) =>
        [name, await context.decodeAudioData(sample.slice(0))]));
      return Object.fromEntries(decoded);
    })().catch(() => null));
  }
  const pending = buffers.get(font);
  const decoded = await pending;
  if (!decoded && buffers.get(font) === pending) buffers.delete(font);
  return decoded;
}

export function prepareSound(font) {
  return unlock(font).catch(() => null);
}

function volume(level) {
  const node = context.createGain();
  node.gain.value = level;
  return node;
}

function play(buffer, output, { level = 0, loop = false, rate = 1, when = context.currentTime } = {}) {
  const node = context.createBufferSource();
  const gain = volume(level);
  node.buffer = buffer;
  node.loop = loop;
  node.playbackRate.value = rate;
  node.connect(gain);
  gain.connect(output);
  node.onended = () => {
    effects.delete(node);
    node.disconnect();
    gain.disconnect();
  };
  if (!loop) effects.add(node);
  node.start(when);
  return { node, gain };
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

function startBlade(decoded, ignite) {
  const output = volume(0);
  output.connect(master);
  const when = context.currentTime + .006;
  const hum = play(decoded.hum, output, { level: .53, loop: true, when });
  const low = play(decoded.low, output, { loop: true, when });
  const high = play(decoded.high, output, { loop: true, when });
  output.gain.setValueAtTime(0, when);
  output.gain.linearRampToValueAtTime(1, when + (ignite ? .39 : .035));
  if (ignite) play(decoded.ignite, master, { level: .82, when });
  return { hum, low, high, output, speed: 0, time: when, doppler: 0, decoded };
}

function releaseBlade(retract, crossfade = false) {
  const running = blade;
  if (!running) return;
  blade = null;
  const now = context.currentTime;
  const tail = retract ? .22 : crossfade ? .045 : .018;
  hold(running.output.gain, now);
  running.output.gain.linearRampToValueAtTime(0, now + tail);
  running.hum.node.addEventListener('ended', () => running.output.disconnect(), { once: true });
  for (const layer of [running.hum, running.low, running.high]) layer.node.stop(now + tail);
  if (retract && context.state === 'running') play(running.decoded.retract, master, { level: .8 });
}

function stopEffects() {
  for (const node of effects) node.stop();
  effects.clear();
}

export async function setSound(enabled, effect, font = 'teensy') {
  const request = ++revision;
  if (!enabled) {
    stopEffects();
    releaseBlade(effect === 'retract');
    return;
  }
  try {
    const decoded = await unlock(font);
    if (!decoded || request !== revision || blade?.decoded === decoded) return;
    if (blade) {
      stopEffects();
      releaseBlade(false, true);
    }
    blade = startBlade(decoded, effect === 'ignite');
  } catch { /* Visual and motion controls do not depend on audio. */ }
}

export function soundMovement(speed, tail) {
  const running = blade;
  if (!running || context.state !== 'running') return;
  const now = context.currentTime;
  const amount = Math.min(1, Math.max(0, (speed - 16) / 270));
  const weight = Math.min(1, Math.max(0, (amount - .18) / .82));
  const level = Math.pow(amount, .9);
  const slope = now - running.time < .22 ? (speed - running.speed) / Math.max(.016, now - running.time) : 0;
  running.doppler += (Math.max(-1, Math.min(1, slope / 2200)) * .11 - running.doppler) * .48;
  running.speed = speed;
  running.time = now;
  const rate = 1 + amount * .055 + running.doppler;
  for (const [parameter, value, idle, pass] of [
    [running.hum.gain.gain, .53 - level * .36, .53],
    [running.low.gain.gain, Math.cos(weight * Math.PI / 2) * level * .91, 0],
    [running.high.gain.gain, Math.sin(weight * Math.PI / 2) * level * .88, 0],
    [running.low.node.playbackRate, rate, 1, 1 - amount * .085],
    [running.high.node.playbackRate, rate, 1, 1 - amount * .085],
  ]) {
    hold(parameter, now);
    parameter.setTargetAtTime(value, now, .025);
    if (pass != null) parameter.setTargetAtTime(pass, now + tail, .036);
    parameter.setTargetAtTime(idle, now + tail + (pass != null ? .075 : 0), .062);
  }
}

export function soundClash() {
  if (!blade || context.state !== 'running') return;
  const count = clashes.length;
  lastStrike = (lastStrike + 1 + Math.floor(Math.random() * (count - 1))) % count;
  play(blade.decoded[clashes[lastStrike]], master, { level: .78, rate: .96 + Math.random() * .08 });
  soundMovement(300, .075);
}
