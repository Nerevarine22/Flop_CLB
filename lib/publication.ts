const minute = 60_000;
const scanInterval = 4 * 60 * minute;

// Share the last confirmed publication across client-side navigation.
let latest = 0;
let checkedAt = 0;
let checking: Promise<void> | undefined;

export async function readLive<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("Publication unavailable");
  return response.json();
}

async function checkVersion() {
  const { through } = await readLive<{ through: number }>("/api/version");
  if (!Number.isSafeInteger(through) || through <= 0) throw new Error("Invalid scan time");
  latest = Math.max(latest, through);
  checkedAt = Date.now();
}

export function watchPublication<T extends { through: number }>(
  through: number,
  load: () => Promise<T>,
  apply: (snapshot: T) => void,
) {
  latest = Math.max(latest, through);
  const due = through * 1000 + scanInterval;
  return whileVisible(async (visible) => {
    const now = Date.now();
    if (latest <= through && now < due) return due - now;
    if (latest <= through && now - checkedAt >= minute) {
      checking ??= checkVersion().finally(() => {
        checking = undefined;
      });
      await checking;
    }
    if (!visible()) return;
    if (latest <= through) return checkedAt + minute - Date.now();

    const snapshot = await load();
    // Activity and the board can expire at different Cloudflare edges.
    if (!Number.isSafeInteger(snapshot.through) || snapshot.through < latest)
      throw new Error("Snapshot still updating");
    if (visible()) apply(snapshot);
  });
}

// A successful task can request its next check in milliseconds. Failed
// requests back off, leaving the last good screen in place.
export function whileVisible(task: (visible: () => boolean) => Promise<number | void>) {
  let timer: ReturnType<typeof setTimeout>;
  let busy = false;
  let disposed = false;
  let retry = 0;

  function visible() {
    return !disposed && !document.hidden && navigator.onLine !== false;
  }

  async function check() {
    clearTimeout(timer);
    if (busy || !visible()) return;
    busy = true;
    try {
      const delay = await task(visible);
      retry = 0;
      if (visible() && delay !== undefined) timer = setTimeout(check, delay);
    } catch {
      retry = Math.min(minute, retry ? retry * 2 : 10_000);
      if (visible()) timer = setTimeout(check, retry);
    } finally {
      busy = false;
    }
  }

  void check();
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
  return () => {
    disposed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    window.removeEventListener("online", check);
  };
}
