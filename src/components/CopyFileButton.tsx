"use client";

import { useState } from "react";

/**
 * Copy button for the Apps Script. The script is fetched from a plain file so
 * the teacher does not have to extract the GitHub zip just to reach it.
 */
export function CopyFileButton({
  src,
  label = "కాపీ చేయండి",
}: {
  src: string;
  label?: string;
}) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "fail">("idle");

  async function copy() {
    setState("busy");
    try {
      const res = await fetch(src, { cache: "no-store" });
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("fail");
    }
    window.setTimeout(() => setState("idle"), 2500);
  }

  return (
    <button
      onClick={() => void copy()}
      className={`rounded-lg px-3.5 py-2 text-[13px] font-semibold transition ${
        state === "done"
          ? "bg-good text-ink"
          : state === "fail"
            ? "border border-bad/40 bg-bad/10 text-bad"
            : "bg-accent text-ink hover:bg-accent-2"
      }`}
    >
      {state === "busy"
        ? "తీసుకుంటున్నా…"
        : state === "done"
          ? "కాపీ అయింది ✓"
          : state === "fail"
            ? "కాపీ కాలేదు — కింద ఫైల్ download చేయండి"
            : label}
    </button>
  );
}
