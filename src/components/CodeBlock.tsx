"use client";

import { useEffect, useRef, useState } from "react";

export function CodeBlock({
  code,
  lang,
  filename,
}: {
  code: string;
  lang: string;
  filename?: string;
}) {
  const codeRef = useRef<HTMLElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [lines, setLines] = useState(0);

  useEffect(() => {
    setLines(code.split("\n").length);
    let alive = true;
    void (async () => {
      try {
        const Prism = (await import("prismjs")).default;
        await import("prismjs/components/prism-dart");
        await import("prismjs/components/prism-yaml");
        await import("prismjs/components/prism-sql");
        await import("prismjs/components/prism-json");
        await import("prismjs/components/prism-typescript");
        if (!alive || !codeRef.current) return;
        const grammar = Prism.languages[lang] ?? Prism.languages.clike;
        codeRef.current.innerHTML = Prism.highlight(code, grammar, lang);
      } catch {
        if (codeRef.current) codeRef.current.textContent = code;
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, lang]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-[#070a10]">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-panel/60 px-3 py-2">
        <div className="hud flex min-w-0 items-center gap-2 text-[10.5px] text-mist">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
          <span className="truncate">{filename ?? lang}</span>
          <span className="shrink-0 text-mist/50">· {lines} lines</span>
        </div>
        <button
          onClick={() => void copy()}
          className="hud shrink-0 rounded-md border border-line bg-ink px-2 py-1 text-[10px] text-mist transition hover:border-accent/40 hover:text-accent"
        >
          {copied ? "copied ✓" : "copy"}
        </button>
      </div>
      <pre className="code-block max-h-[560px] overflow-auto border-0 rounded-none">
        <code ref={codeRef} className={`language-${lang}`}>
          {code}
        </code>
      </pre>
    </div>
  );
}
