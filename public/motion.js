const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const angleDelta = (now, before) => (now - before + 540) % 360 - 180;
const components = (...values) => values.some(Number.isFinite)
  ? values.map(value => Number.isFinite(value) ? value : null)
  : null;

export function createMotionReader() {
  let gravity;
  let previousPose;
  let centerRoll;
  let lastGyro = -Infinity;
  let lastPose = -Infinity;
  let lastImpact = -Infinity;
  let lastFast = -Infinity;
  let peak = 0;

  function rotation(now, rate, signedRate, tilt = null) {
    const hit = now - lastImpact < 105 && now - lastFast < 240
      && peak >= 115 && rate < peak * .53;
    if (hit || now - lastFast >= 240) peak = 0;
    if (hit) lastImpact = -Infinity;
    if (rate >= 115) {
      lastFast = now;
      peak = Math.max(peak, rate);
    }
    return { speed: Math.min(rate, 500), tilt: tilt ?? clamp(signedRate / 14, -22, 22), hit };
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
      if (linear) impulse = Math.hypot(...linear);
      if (impulse > 8.5) lastImpact = now;

      const rate = spin ? Math.hypot(...spin) : 0;
      if (rate > 4) lastGyro = now;
      if (spin && now - lastGyro < 150) {
        return rotation(now, rate, spin[0] || spin[2] || spin[1] || 0);
      }
      if (now - lastPose < 150) return { hit: false };
      const speed = clamp((impulse - 1.2) * 22, 0, 380);
      return { speed, tilt: Math.sign(linear?.[0] || 1) * speed / 22, hit: false };
    },
    orientation({ alpha, beta, gamma }, now) {
      const pose = components(alpha, beta, gamma);
      if (!pose) return null;
      const previous = previousPose;
      previousPose = { pose, now };
      if (gamma != null) centerRoll ??= gamma;
      const tilt = Number.isFinite(gamma) ? clamp(angleDelta(gamma, centerRoll) * .55, -24, 24) : null;
      const elapsed = now - previous?.now;
      const useGyro = now - lastGyro < 150;
      if (!previous || elapsed < 8 || elapsed > 250) return useGyro ? {} : { tilt };
      lastPose = now;
      if (useGyro) return {};

      const rate = pose.map((value, index) => {
        const before = previous.pose[index];
        return value == null || before == null ? 0 : clamp(angleDelta(value, before) * 1000 / elapsed, -500, 500);
      });
      return rotation(now, Math.hypot(...rate), rate[2] || rate[1] || rate[0], tilt);
    },
  };
}
