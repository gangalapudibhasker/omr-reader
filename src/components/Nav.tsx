"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { isBrowser, loadDB } from "@/lib/offline";

const LINKS = [
  { href: "/guide", label: "📱 మొబైల్ గైడ్ + APK", hint: "Install" },
  { href: "/", label: "Dashboard", hint: "Screen 1" },
  { href: "/scan", label: "Scanner", hint: "Screen 2" },
  { href: "/sheet", label: "Sheet Template", hint: "Asset" },
  { href: "/answer-key", label: "Answer Key", hint: "Screen 4" },
  { href: "/results", label: "Results", hint: "Screen 5" },
  { href: "/docs", label: "Architecture", hint: "Flutter" },
];

export function Nav() {
  const pathname = usePathname();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [local, setLocal] = useState(0);

  const refresh = () => {
    if (!isBrowser()) return;
    const db = loadDB();
    setPending(db.queue.length);
    setLocal(db.scans.length);
    setOnline(navigator.onLine);
  };

  useEffect(() => {
    refresh();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("storage", refresh);
    const t = window.setInterval(refresh, 2500);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("storage", refresh);
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    refresh();
  }, [pathname]);

  return (
    <header className="no-print sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="relative grid h-8 w-8 place-items-center rounded-lg border border-accent/40 bg-accent/10">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="7" cy="7" r="2.1" />
              <circle cx="17" cy="7" r="2.1" />
              <circle cx="7" cy="17" r="2.1" />
              <circle cx="17" cy="17" r="2.1" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <span className="leading-tight">
            <span className="block text-[13px] font-semibold tracking-tight text-chalk">
              OMR Scan<span className="text-accent"> Pro</span>
            </span>
            <span className="hud block text-[10px] text-mist/80">grade 10 · maths · 100 mcq</span>
          </span>
        </Link>

        <nav className="order-3 flex w-full flex-wrap items-center gap-1 sm:order-none sm:w-auto sm:flex-1">
          {LINKS.map((l) => {
            const active =
              l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition ${
                  active
                    ? "bg-accent/12 text-accent ring-1 ring-accent/30"
                    : "text-mist hover:bg-white/5 hover:text-chalk"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>

        <div className="hud ml-auto flex items-center gap-2 text-[10.5px]">
          <span
            className={`flex items-center gap-1.5 rounded-md border px-2 py-1 ${
              online
                ? "border-good/30 bg-good/10 text-good"
                : "border-warn/30 bg-warn/10 text-warn"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-good" : "bg-warn"}`} />
            {online ? "online" : "offline"}
          </span>
          <span className="rounded-md border border-line bg-panel px-2 py-1 text-mist">
            device db: {local}
          </span>
          <Link
            href="/results#sync"
            className={`rounded-md border px-2 py-1 transition ${
              pending
                ? "border-accent/40 bg-accent/12 text-accent pulse-ring"
                : "border-line bg-panel text-mist"
            }`}
          >
            sync queue: {pending}
          </Link>
        </div>
      </div>
    </header>
  );
}
