"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function DashboardActions() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function act(kind: "seed" | "reset") {
    setBusy(kind);
    setMsg(null);
    try {
      const res = await fetch(kind === "seed" ? "/api/seed" : "/api/scans", {
        method: kind === "seed" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: kind === "seed" ? JSON.stringify({ count: 6 }) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      setMsg(
        kind === "seed"
          ? `Generated ${String(data.count ?? 0)} demo sheets (${(data.created as string[])?.join(", ") ?? ""})`
          : `Cleared ${String(data.deleted ?? 0)} cloud rows`,
      );
      router.refresh();
    } catch (err) {
      setMsg(`Failed · ${err instanceof Error ? err.message : err}`);
    }
    setBusy(null);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={() => void act("seed")}
        disabled={!!busy}
        className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-1.5 text-[12px] font-medium text-accent transition hover:bg-accent/20 disabled:opacity-50"
      >
        {busy === "seed" ? "Generating…" : "Generate demo sheets"}
      </button>
      <button
        onClick={() => void act("reset")}
        disabled={!!busy}
        className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:border-bad/40 hover:text-bad disabled:opacity-50"
      >
        {busy === "reset" ? "Clearing…" : "Clear cloud scans"}
      </button>
      {msg && <span className="hud text-[10.5px] text-mist">{msg}</span>}
    </div>
  );
}
