"use client";

import { useEffect, useRef, useState } from "react";
import { Wrench } from "lucide-react";

const POLL_MS = 5 * 60 * 1000;

function formatLeft(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** Countdown bar above the storefront and the admin panel; sends the tab to the lock page at zero. */
export default function MaintenanceBanner() {
  // Lock time on this device's clock, or null when no maintenance is announced.
  const [lockAt, setLockAt] = useState<number | null>(null);
  const [left, setLeft] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/maintenance", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setLockAt(data.announced ? data.lockAt + (Date.now() - data.now) : null);
      } catch {
        // Offline or mid-deploy: keep what we have and try again on the next poll.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    const poll = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (lockAt === null) return;
    const tick = () => {
      const ms = lockAt - Date.now();
      setLeft(ms);
      // A second late, so the server is certainly locked by the time we arrive.
      // /maintenance is never cached, unlike the page we are on.
      if (ms <= -1000) {
        clearInterval(timer);
        const area = window.location.pathname.startsWith("/ueadmin") ? "admin" : "store";
        window.location.replace(`/maintenance?from=${area}&t=${Date.now()}`);
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [lockAt]);

  // Fixed headers and full-height screens read --maintenance-bar to make room for the bar.
  useEffect(() => {
    const bar = barRef.current;
    if (lockAt === null || !bar) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty("--maintenance-bar", `${bar.offsetHeight}px`);
    const observer = new ResizeObserver(sync);
    observer.observe(bar);
    sync();
    return () => {
      observer.disconnect();
      root.style.removeProperty("--maintenance-bar");
    };
  }, [lockAt]);

  if (lockAt === null) return null;

  return (
    <div
      ref={barRef}
      role="status"
      className="fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-x-3 bg-amber-400 px-3 py-2 text-center text-xs font-semibold leading-snug text-black sm:text-sm"
    >
      <Wrench className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
      <span>
        Maintenance mode starts in{" "}
        <span aria-live="off" className="whitespace-nowrap font-black tabular-nums">{formatLeft(left)}</span>
        . Please complete or cancel everything in progress before then.
      </span>
    </div>
  );
}
