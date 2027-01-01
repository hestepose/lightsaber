export function createTorch(media, report) {
  let stream;
  let sequence = 0;

  function stopTracks(current) {
    for (const track of current?.getTracks() ?? []) track.stop();
  }

  function stop() {
    sequence++;
    stopTracks(stream);
    stream = null;
    report('off');
  }

  async function start() {
    stopTracks(stream);
    stream = null;
    const request = ++sequence;
    let candidate;
    report('pending');
    try {
      candidate = await media.getUserMedia({
        audio: false,
        video: { facingMode: { exact: 'environment' }, width: { ideal: 320 }, frameRate: { ideal: 10 } },
      });
      if (request !== sequence) return;
      stream = candidate;
      const track = stream.getVideoTracks()[0];
      const capability = track?.getCapabilities?.()?.torch;
      if (capability !== true && !capability?.includes?.(true)) {
        report('unavailable');
        return;
      }
      track.addEventListener('ended', () => {
        if (request !== sequence) return;
        stop();
        report('interrupted');
      }, { once: true });
      await track.applyConstraints({ advanced: [{ torch: true }] });
      if (request !== sequence) return;
      report('on');
      candidate = null;
    } catch (error) {
      if (request !== sequence) return;
      const code = error?.name;
      report(code === 'NotAllowedError' || code === 'SecurityError' ? 'blocked'
        : code === 'NotFoundError' || code === 'OverconstrainedError' ? 'unavailable' : 'interrupted');
    } finally {
      stopTracks(candidate);
      if (candidate === stream) stream = null;
    }
  }

  return { start, stop };
}
