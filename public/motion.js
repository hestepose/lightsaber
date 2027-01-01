const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const angleDelta = (now, before) => (now - before + 540) % 360 - 180;
const radians = Math.PI / 180;
const components = (...values) => values.some(Number.isFinite)
  ? values.map(value => Number.isFinite(value) ? value : null)
  : null;

function quaternion(pose) {
  if (!pose.every(Number.isFinite)) return null;
  const [z, x, y] = pose.map(value => value * radians / 2);
  const [cz, cx, cy] = [Math.cos(z), Math.cos(x), Math.cos(y)];
  const [sz, sx, sy] = [Math.sin(z), Math.sin(x), Math.sin(y)];
  // Device orientation uses intrinsic Z-X-Y rotations.
  return [cz * sx * cy - sz * cx * sy, cz * cx * sy + sz * sx * cy,
    cz * sx * sy + sz * cx * cy, cz * cx * cy - sz * sx * sy];
}

export function createFlickDetector() {
  let lastSample;
  let previous = 0;
  let quietSince;
  let readyUntil = -Infinity;
  let burst;

  function reset() {
    lastSample = undefined;
    previous = 0;
    quietSince = undefined;
    readyUntil = -Infinity;
    burst = undefined;
  }

  return {
    reset,
    sample({ turn, impulse }, now) {
      if (!Number.isFinite(turn) && !Number.isFinite(impulse)) return false;
      const rotation = Number.isFinite(turn) ? turn : null;
      const acceleration = Number.isFinite(impulse) ? impulse : 0;
      const boost = rotation >= 125 ? clamp((acceleration - 3) / 12, 0, .23) : 0;
      const intensity = Math.min(2.4, rotation == null ? acceleration / 13 : rotation / 220 + boost);
      const elapsed = now - (lastSample ?? now);
      if (elapsed > 125 || elapsed < 0) reset();
      const dt = lastSample == null ? 0 : Math.min(40, elapsed);
      const before = previous;
      lastSample = now;
      previous = intensity;
      if (intensity <= .28) {
        quietSince ??= now;
        // Leave room for the turn to build without staying armed through slow handling.
        if (now - quietSince >= 80) readyUntil = now + 85;
      } else {
        quietSince = undefined;
      }
      if (!burst && now <= readyUntil && intensity >= .42) {
        burst = { start: now, peak: intensity, peakAt: now, turnPeak: null, area: 0, samples: 0 };
        readyUntil = -Infinity;
      }
      if (burst) {
        if (rotation != null) burst.turnPeak = Math.max(burst.turnPeak ?? 0, rotation);
        if (intensity > burst.peak) {
          burst.peak = intensity;
          burst.peakAt = now;
        }
        if (intensity >= .52 && dt > 0) burst.samples++;
        burst.area += (before + intensity) * dt / 2;
        const braking = intensity <= burst.peak * .58;
        const quickRise = burst.peakAt - burst.start <= 115;
        const clearTurn = burst.turnPeak == null || burst.turnPeak >= 185;
        if (now - burst.start <= 200 && quickRise && braking && clearTurn
          && burst.samples >= 2 && burst.peak >= 1.04 && burst.area >= 48) {
          reset();
          return true;
        }
        if (intensity < .42 || now - burst.start > 200) burst = undefined;
      }
      return false;
    },
  };
}

export function createMotionReader() {
  let gravity;
  let previousPose;
  let lastGyro = -Infinity;
  let lastPose = -Infinity;
  let lastImpact = -Infinity;
  let lastFast = -Infinity;
  let peak = 0;
  let linearSpeed = 0;
  let lastLinear = -Infinity;
  let latestImpulse = 0;
  let lastAcceleration = -Infinity;

  function rotation(now, rate, direction, source) {
    const hit = now - lastImpact < 105 && now - lastFast < 240
      && peak >= 115 && rate < peak * .53;
    if (hit || now - lastFast >= 240) peak = 0;
    if (hit) lastImpact = -Infinity;
    if (rate >= 115) {
      lastFast = now;
      peak = Math.max(peak, rate);
    }
    const swing = !hit && now - lastLinear < 100 ? Math.max(rate, linearSpeed) : rate;
    const impulse = now - lastAcceleration < 65 ? latestImpulse : undefined;
    return { speed: Math.min(swing, 500), direction, hit, source, turn: rate, impulse };
  }

  function swingSpeed(impulse) {
    return clamp((impulse - 1.2) * 22, 0, 380);
  }

  return {
    motion({ rotationRate, acceleration, accelerationIncludingGravity }, now) {
      const spin = components(rotationRate?.alpha, rotationRate?.beta, rotationRate?.gamma);
      const linear = components(acceleration?.x, acceleration?.y, acceleration?.z);
      const withGravity = components(accelerationIncludingGravity?.x, accelerationIncludingGravity?.y,
        accelerationIncludingGravity?.z);
      if (!spin && !linear && !withGravity) return null;

      let impulse = 0;
      if (withGravity) {
        const point = withGravity.map(value => value ?? 0);
        gravity ??= point;
        if (!linear) impulse = Math.hypot(...point.map((value, index) => value - gravity[index]));
        gravity = gravity.map((value, index) => value + (point[index] - value) * .13);
      }
      if (linear) {
        impulse = Math.hypot(...linear);
        linearSpeed = swingSpeed(impulse);
        lastLinear = now;
      }
      if (linear || withGravity) {
        latestImpulse = impulse;
        lastAcceleration = now;
      }
      if (impulse > 8.5) lastImpact = now;

      const rate = spin ? Math.hypot(...spin) : 0;
      if (rate > 4) lastGyro = now;
      if (spin && (now - lastGyro < 600 || (!linear && !withGravity && now - lastPose >= 150))) {
        const dominant = spin.reduce((best, value) => Math.abs(value) > Math.abs(best) ? value : best, 0);
        return rotation(now, rate, Math.sign(dominant), 'gyro');
      }
      if (now - lastPose < 150) return null;
      return { speed: swingSpeed(impulse), direction: 0, source: 'accelerometer', impulse: linear || withGravity ? impulse : undefined };
    },
    orientation({ alpha, beta, gamma }, now) {
      const pose = components(alpha, beta, gamma);
      if (!pose) return null;
      const previous = previousPose;
      const rotationPose = quaternion(pose);
      previousPose = { pose, now, rotationPose };
      const elapsed = now - previous?.now;
      const useGyro = now - lastGyro < 600;
      lastPose = now;
      if (useGyro) return null;
      if (!previous || elapsed < 8 || elapsed > 250) {
        return { speed: now - lastLinear < 100 ? linearSpeed : 0, source: 'orientation' };
      }

      const rate = pose.map((value, index) => {
        const before = previous.pose[index];
        return value == null || before == null ? 0 : clamp(angleDelta(value, before) * 1000 / elapsed, -500, 500);
      });
      const direction = Math.sign(rate[0] || rate[2] || rate[1]);
      const dot = rotationPose && previous.rotationPose
        ? Math.abs(rotationPose.reduce((sum, value, index) => sum + value * previous.rotationPose[index], 0))
        : null;
      const speed = dot == null ? Math.hypot(...rate) : 2 * Math.acos(Math.min(1, dot)) / radians * 1000 / elapsed;
      return rotation(now, speed, direction, 'orientation');
    },
  };
}
