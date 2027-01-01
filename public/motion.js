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
  let lastSample = -Infinity;
  let quietSince = Infinity;
  let onset = Infinity;

  function reset() {
    lastSample = -Infinity;
    quietSince = onset = Infinity;
  }

  return {
    reset,
    sample({ speed, source }, now) {
      if (!Number.isFinite(speed)) return false;
      if (now - lastSample > 160) reset();
      lastSample = now;
      if (speed <= 35) {
        if (onset !== Infinity) quietSince = Infinity;
        quietSince = Math.min(quietSince, now);
        onset = Infinity;
        return false;
      }
      if (now - quietSince < 260) {
        quietSince = Infinity;
        return false;
      }
      onset = Math.min(onset, now);
      const threshold = source === 'accelerometer' ? 305 : 330;
      if (now - onset > 120 || speed < threshold) return false;
      reset();
      return true;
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
    return { speed: Math.min(swing, 500), direction, hit, source };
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
      if (impulse > 8.5) lastImpact = now;

      const rate = spin ? Math.hypot(...spin) : 0;
      if (rate > 4) lastGyro = now;
      if (spin && (now - lastGyro < 600 || (!linear && !withGravity && now - lastPose >= 150))) {
        const dominant = spin.reduce((best, value) => Math.abs(value) > Math.abs(best) ? value : best, 0);
        return rotation(now, rate, Math.sign(dominant), 'gyro');
      }
      if (now - lastPose < 150) return null;
      return { speed: swingSpeed(impulse), direction: 0, source: 'accelerometer' };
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
