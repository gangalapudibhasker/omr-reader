"use client";

import { useMemo, useRef, useState } from "react";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { BLANK, OPTION_LABELS } from "@/lib/omr/layout";

type Props = {
  initial: {
    id: string;
    name: string;
    examTitle: string;
    answers: string;
    sheetCode: string;
    correctMark: number;
    negativeMark: number;
  } | null;
};

export function AnswerKeyEditor({ initial }: Props) {
  const [answers, setAnswers] = useState(initial?.answers ?? BLANK.repeat(TOTAL_QUESTIONS));
  const [name, setName] = useState(initial?.name ?? "");
  const [examTitle, setExamTitle] = useState(initial?.examTitle ?? "");
  const [correctMark, setCorrectMark] = useState(initial?.correctMark ?? 1);
  const [negativeMark, setNegativeMark] = useState(initial?.negativeMark ?? 0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const cellsRef = useRef<(HTMLDivElement | null)[]>([]);

  const setAt = (i: number, v: string) => {
    setAnswers((prev) => {
      const next = prev.slice(0, i) + v + prev.slice(i + 1);
      return next;
    });
    setDirty(true);
  };

  const distribution = useMemo(() => {
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, "-": 0 };
    for (const c of answers) counts[c] = (counts[c] ?? 0) + 1;
    return counts;
  }, [answers]);

  const filled = TOTAL_QUESTIONS - distribution["-"];

  function bulk(pattern: string) {
    let next = "";
    for (let i = 0; i < TOTAL_QUESTIONS; i++) next += pattern[i % pattern.length];
    setAnswers(next);
    setDirty(true);
  }

  function parsePasted(text: string) {
    const out = new Array(TOTAL_QUESTIONS).fill(BLANK);
    const re = /(\d{1,3})\s*[:.)\-]?\s*([A-Da-d])/g;
    let m: RegExpExecArray | null;
    let found = 0;
    while ((m = re.exec(text)) !== null) {
      const q = parseInt(m[1], 10);
      if (q >= 1 && q <= TOTAL_QUESTIONS) {
        out[q - 1] = m[2].toUpperCase();
        found++;
      }
    }
    if (!found) {
      // fall back: bare sequence of letters "A B C D ..."
      const letters = text.toUpperCase().replace(/[^ABCD]/g, "");
      for (let i = 0; i < Math.min(letters.length, TOTAL_QUESTIONS); i++) out[i] = letters[i];
      found = Math.min(letters.length, TOTAL_QUESTIONS);
    }
    setAnswers(out.join(""));
    setDirty(true);
    setPasteOpen(false);
    setToast({ kind: "ok", text: `Imported ${found} answers from text` });
  }

  async function save(asNewVersion: boolean) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/answer-key", {
        method: asNewVersion ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, name, examTitle, correctMark, negativeMark }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setDirty(false);
      setToast({
        kind: "ok",
        text: asNewVersion
          ? "New key version created and activated"
          : `Master key saved · ${filled}/${TOTAL_QUESTIONS} answered`,
      });
    } catch (err) {
      setToast({ kind: "bad", text: `Save failed · ${err instanceof Error ? err.message : err}` });
    }
    setBusy(false);
  }

  const onCellKeyDown = (i: number, e: React.KeyboardEvent) => {
    const k = e.key.toUpperCase();
    if (OPTION_LABELS.includes(k as (typeof OPTION_LABELS)[number])) {
      setAt(i, k);
      e.preventDefault();
      focusCell(i + 1);
      return;
    }
    if (k === "BACKSPACE" || k === "DELETE" || k === "-") {
      setAt(i, BLANK);
      e.preventDefault();
      return;
    }
    const cols = 5;
    if (e.key === "ArrowRight") focusCell(i + 1);
    else if (e.key === "ArrowLeft") focusCell(i - 1);
    else if (e.key === "ArrowDown") focusCell(i + cols);
    else if (e.key === "ArrowUp") focusCell(i - cols);
    else return;
    e.preventDefault();
  };

  const focusCell = (i: number) => {
    if (i < 0 || i >= TOTAL_QUESTIONS) return;
    cellsRef.current[i]?.querySelector<HTMLButtonElement>("button[data-opt='A']")?.focus();
    cellsRef.current[i]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="block">
            <span className="hud mb-1 block text-[9.5px] uppercase tracking-wider text-mist">
              key name
            </span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDirty(true);
              }}
              className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-[13px] text-chalk outline-none focus:border-accent/60"
              placeholder="Grade 10 Maths · Term 2"
            />
          </label>
          <label className="block">
            <span className="hud mb-1 block text-[9.5px] uppercase tracking-wider text-mist">
              exam title printed on sheet
            </span>
            <input
              value={examTitle}
              onChange={(e) => {
                setExamTitle(e.target.value);
                setDirty(true);
              }}
              className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-[13px] text-chalk outline-none focus:border-accent/60"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="hud mb-1 block text-[9.5px] uppercase tracking-wider text-mist">
                + mark
              </span>
              <input
                type="number"
                step="0.25"
                value={correctMark}
                onChange={(e) => {
                  setCorrectMark(Number(e.target.value));
                  setDirty(true);
                }}
                className="hud w-full rounded-lg border border-line bg-ink px-3 py-2 text-[13px] text-chalk outline-none focus:border-accent/60"
              />
            </label>
            <label className="block">
              <span className="hud mb-1 block text-[9.5px] uppercase tracking-wider text-mist">
                − mark
              </span>
              <input
                type="number"
                step="0.25"
                value={negativeMark}
                onChange={(e) => {
                  setNegativeMark(Number(e.target.value));
                  setDirty(true);
                }}
                className="hud w-full rounded-lg border border-line bg-ink px-3 py-2 text-[13px] text-chalk outline-none focus:border-accent/60"
              />
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <button
            onClick={() => save(false)}
            disabled={busy || !initial}
            className="rounded-lg bg-accent px-3.5 py-2 text-[12.5px] font-semibold text-ink transition hover:bg-accent-2 disabled:opacity-40"
          >
            {busy ? "Saving…" : "Save master key"}
          </button>
          <button
            onClick={() => save(true)}
            disabled={busy}
            className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-mist transition hover:text-chalk"
          >
            Save as new version
          </button>
          <button
            onClick={() => setPasteOpen((v) => !v)}
            className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-mist transition hover:text-chalk"
          >
            {pasteOpen ? "Close paste import" : "Import from text"}
          </button>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {(["ABCD", "BCDA", "CDAB", "DABC"] as const).map((p) => (
              <button
                key={p}
                onClick={() => bulk(p)}
                title={`Repeat pattern ${p}`}
                className="hud rounded-md border border-line bg-panel px-2 py-1 text-[10.5px] text-mist transition hover:border-accent/40 hover:text-accent"
              >
                {p}
              </button>
            ))}
            <button
              onClick={() => bulk(BLANK)}
              className="hud rounded-md border border-line bg-panel px-2 py-1 text-[10.5px] text-mist transition hover:text-bad"
            >
              clear
            </button>
            <button
              onClick={() => {
                let next = "";
                for (let i = 0; i < TOTAL_QUESTIONS; i++)
                  next += OPTION_LABELS[Math.floor(Math.random() * 4)];
                setAnswers(next);
                setDirty(true);
              }}
              className="hud rounded-md border border-line bg-panel px-2 py-1 text-[10.5px] text-mist transition hover:text-warn"
            >
              random
            </button>
          </div>
        </div>

        {pasteOpen && (
          <div className="mt-3 rounded-xl border border-line bg-ink p-3">
            <p className="hud text-[10.5px] text-mist">
              paste any of these formats: “1.A 2.B …”, “1) A”, or a bare letter sequence
            </p>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder={"1. B\n2. C\n3. A\n..."}
              className="hud mt-2 w-full rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
            />
            <button
              onClick={() => parsePasted(pasteText)}
              className="mt-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[12px] font-medium text-accent transition hover:bg-accent/20"
            >
              Parse &amp; fill
            </button>
          </div>
        )}

        {toast && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${
              toast.kind === "ok"
                ? "border-good/40 bg-good/10 text-good"
                : "border-bad/40 bg-bad/10 text-bad"
            }`}
          >
            {toast.text}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="hud flex flex-wrap items-center gap-2 text-[10.5px]">
            {OPTION_LABELS.map((o) => (
              <span
                key={o}
                className="rounded-md border border-line bg-panel px-2 py-1 text-mist"
              >
                {o} <span className="text-chalk">{distribution[o] ?? 0}</span>
              </span>
            ))}
            <span
              className={`rounded-md border px-2 py-1 ${
                distribution["-"] ? "border-warn/40 bg-warn/10 text-warn" : "border-line bg-panel text-mist"
              }`}
            >
              unset <span>{distribution["-"]}</span>
            </span>
          </div>
          <div className="hud ml-auto text-[10.5px] text-mist">
            {dirty ? <span className="text-warn">unsaved changes</span> : "in sync with cloud"}
          </div>
        </div>
      </div>

      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-chalk">
            100 questions · tap an option or focus a cell and type A–D
          </h2>
          <div className="hud text-[10.5px] text-mist">
            {filled}/{TOTAL_QUESTIONS} set · arrow keys to move · delete to clear
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: TOTAL_QUESTIONS }, (_, i) => {
            const value = answers[i] ?? BLANK;
            return (
              <div
                key={i}
                ref={(el) => {
                  cellsRef.current[i] = el;
                }}
                className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 transition ${
                  value === BLANK ? "border-warn/25 bg-warn/5" : "border-line bg-panel"
                }`}
              >
                <span className="hud w-6 shrink-0 text-right text-[10px] text-mist/80">
                  {i + 1}
                </span>
                <div className="flex flex-1 gap-0.5">
                  {OPTION_LABELS.map((o) => (
                    <button
                      key={o}
                      data-opt={o}
                      onClick={() => setAt(i, o)}
                      onKeyDown={(e) => onCellKeyDown(i, e)}
                      className={`flex-1 rounded px-0 py-1 text-[11px] font-semibold transition focus:outline-none focus:ring-1 focus:ring-accent ${
                        value === o
                          ? "bg-accent text-ink"
                          : "bg-white/4 text-mist hover:bg-white/10 hover:text-chalk"
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                  <button
                    onClick={() => setAt(i, BLANK)}
                    title="clear"
                    className={`rounded px-1 text-[11px] transition ${
                      value === BLANK ? "bg-warn/25 text-warn" : "text-mist/40 hover:text-bad"
                    }`}
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card p-4">
        <h3 className="text-[13px] font-semibold text-chalk">Key string (100 chars)</h3>
        <p className="hud mt-1 text-[10.5px] text-mist">
          this is exactly what is stored in the SQLite/Isar `answer_keys.answers` column and
          mirrored to Postgres
        </p>
        <div className="hud mt-2 break-all rounded-lg border border-line bg-ink p-3 text-[11.5px] leading-relaxed text-good/90">
          {answers}
        </div>
        <div className="mt-2 flex gap-2">
          <button
            onClick={() => {
              void navigator.clipboard?.writeText(answers);
              setToast({ kind: "ok", text: "Key string copied to clipboard" });
            }}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
          >
            Copy
          </button>
        </div>
      </div>
    </div>
  );
}
