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

export function createMotionReader() {
  let gravity;
  let previousPose;
  let zeroRoll;
  let tilt = 0;
  let lastTiltTime;
  let lastGyro = -Infinity;
  let lastPose = -Infinity;
  let lastRoll = -Infinity;
  let lastImpact = -Infinity;
  let lastFast = -Infinity;
  let peak = 0;

  function rotation(now, rate, direction, source) {
    const hit = now - lastImpact < 105 && now - lastFast < 240
      && peak >= 115 && rate < peak * .53;
    if (hit || now - lastFast >= 240) peak = 0;
    if (hit) lastImpact = -Infinity;
    if (rate >= 115) {
      lastFast = now;
      peak = Math.max(peak, rate);
    }
    return { speed: Math.min(rate, 500), tilt, direction, hit, source };
  }

  return {
    recenter() {
      zeroRoll = previousPose?.roll;
      tilt = 0;
      lastTiltTime = undefined;
      lastImpact = lastFast = -Infinity;
      peak = 0;
    },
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
      if (linear) impulse = Math.hypot(...linear);
      if (impulse > 8.5) lastImpact = now;

      const rate = spin ? Math.hypot(...spin) : 0;
      const elapsed = clamp((now - (lastTiltTime ?? now - 16)) / 1000, 0, .05);
      lastTiltTime = now;
      if (rate > 4) lastGyro = now;
      if (spin && (now - lastGyro < 600 || (!linear && !withGravity && now - lastPose >= 150))) {
        const rollRate = Math.abs(spin[0] ?? 0) > 2.5 ? spin[0] : 0;
        if (now - lastRoll >= 220) tilt *= Math.exp(-elapsed * 2.5);
        tilt = clamp(tilt + rollRate * elapsed, -34, 34);
        const dominant = spin.reduce((best, value) => Math.abs(value) > Math.abs(best) ? value : best, 0);
        const sample = rotation(now, rate, Math.sign(Math.abs(rollRate) >= rate * .35 ? rollRate : dominant), 'gyro');
        const offAxis = Math.abs(spin[2]) >= Math.abs(spin[1]) ? spin[2] : spin[1];
        sample.deflection = Math.sign(offAxis) * clamp((Math.abs(offAxis) - Math.abs(rollRate) - 28) / 17, 0, 10);
        return sample;
      }
      if (now - lastPose < 150) return null;
      const speed = clamp((impulse - 1.2) * 22, 0, 380);
      const direction = Math.sign(linear?.[0] || linear?.[1] || 1);
      tilt = clamp(direction * speed / 22, -22, 22);
      const sample = rotation(now, speed, direction, 'accelerometer');
      return { ...sample, hit: false };
    },
    orientation({ alpha, beta, gamma }, now) {
      const pose = components(alpha, beta, gamma);
      if (!pose) return null;
      // Project gravity into the screen plane to measure roll when the phone is upright.
      const vertical = Math.sin((beta ?? 0) * radians);
      const sideways = Math.sin((gamma ?? 0) * radians) * Math.cos((beta ?? 0) * radians);
      const roll = Math.hypot(vertical, sideways) > .32
        ? Math.atan2(-sideways, vertical) / radians : null;
      const previous = previousPose;
      const rotationPose = quaternion(pose);
      previousPose = { pose, now, roll, rotationPose };
      const elapsed = now - previous?.now;
      const useGyro = now - lastGyro < 600;
      lastPose = now;
      if (roll != null) {
        lastRoll = now;
        zeroRoll ??= roll;
        const relative = angleDelta(roll, zeroRoll);
        const target = Math.abs(relative) <= 1 ? 0 : clamp(relative, -34, 34);
        const dt = clamp(elapsed || 16, 8, 80);
        tilt += (target - tilt) * (1 - Math.exp(-dt / (useGyro ? 145 : 48)));
      }
      if (useGyro) return { tilt };
      if (!previous || elapsed < 8 || elapsed > 250) return { tilt, speed: 0, source: 'orientation' };

      const rate = pose.map((value, index) => {
        const before = previous.pose[index];
        return value == null || before == null ? 0 : clamp(angleDelta(value, before) * 1000 / elapsed, -500, 500);
      });
      const direction = roll == null || previous.roll == null
        ? Math.sign(rate[0] || rate[2] || rate[1]) : Math.sign(angleDelta(roll, previous.roll) || rate[0]);
      const dot = rotationPose && previous.rotationPose
        ? Math.abs(rotationPose.reduce((sum, value, index) => sum + value * previous.rotationPose[index], 0))
        : null;
      const speed = dot == null ? Math.hypot(...rate) : 2 * Math.acos(Math.min(1, dot)) / radians * 1000 / elapsed;
      return rotation(now, speed, direction, 'orientation');
    },
  };
}
