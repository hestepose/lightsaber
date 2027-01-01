export function createScreenLock(request, canLock, report) {
  let lock;
  let pending = false;
  let wanted = false;

  async function update(enable) {
    wanted = enable;
    if (!request) return;
    if (!wanted || !canLock()) {
      const old = lock;
      lock = null;
      report(false);
      await old?.release().catch(() => {});
      return;
    }
    if (lock || pending) return;
    pending = true;
    try {
      const next = await request();
      if (!wanted || !canLock()) {
        await next.release();
        return;
      }
      if (next.released) return;
      lock = next;
      report(true);
      next.addEventListener('release', () => {
        if (lock !== next) return;
        lock = null;
        report(false);
      }, { once: true });
    } catch {
      report(false);
    } finally {
      pending = false;
    }
  }

  return update;
}
