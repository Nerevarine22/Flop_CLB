"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const interval = 15 * 60 * 1000;
const scanTime = 4 * 60 * 60 * 1000;
let lastCheck = 0;
let latest = 0;

// Only the two dashboards poll. A hidden tab or a new scan that isn't
// due yet should not generate any traffic.
export function usePublication(through: number) {
  const router = useRouter();
  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      if (document.hidden || Date.now() < through * 1000 + scanTime) return;
      if (Date.now() - lastCheck >= interval) {
        lastCheck = Date.now();
        try {
          const res = await fetch("/api/version", { signal: AbortSignal.timeout(10000) });
          if (!res.ok) return;
          const data = await res.json();
          if (Number.isSafeInteger(data.through)) latest = Math.max(latest, data.through);
        } catch {
          return; // Keep the current data while offline.
        }
      }
      if (disposed || document.hidden || latest <= through || retry) return;
      router.refresh();
      // The first request can trigger ISR and receive the previous page.
      retry = setTimeout(() => {
        retry = undefined;
        if (!document.hidden) router.refresh();
      }, 4000);
    }
    void check();
    const timer = setInterval(check, interval);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [through, router]);
}
