import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="hud text-[10.5px] uppercase tracking-[0.18em] text-accent">
          {eyebrow}
        </div>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-chalk sm:text-[28px]">
          {title}
        </h1>
        {subtitle && <p className="mt-1.5 max-w-3xl text-[13px] text-mist">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Card({
  children,
  className = "",
  title,
  hint,
  right,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  hint?: string;
  right?: ReactNode;
}) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            {title && <h2 className="text-[13px] font-semibold text-chalk">{title}</h2>}
            {hint && <p className="hud mt-0.5 text-[10px] text-mist">{hint}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Badge({
  children,
  tone = "mist",
}: {
  children: ReactNode;
  tone?: "mist" | "good" | "warn" | "bad" | "accent";
}) {
  const tones: Record<string, string> = {
    mist: "border-line bg-panel text-mist",
    good: "border-good/30 bg-good/10 text-good",
    warn: "border-warn/30 bg-warn/10 text-warn",
    bad: "border-bad/30 bg-bad/10 text-bad",
    accent: "border-accent/30 bg-accent/10 text-accent",
  };
  return (
    <span
      className={`hud inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Metric({
  label,
  value,
  sub,
  tone = "chalk",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "chalk" | "accent" | "good" | "warn" | "bad";
}) {
  const tones: Record<string, string> = {
    chalk: "text-chalk",
    accent: "text-accent",
    good: "text-good",
    warn: "text-warn",
    bad: "text-bad",
  };
  return (
    <div className="card px-4 py-3">
      <div className="hud text-[9.5px] uppercase tracking-[0.14em] text-mist">{label}</div>
      <div className={`mt-1 text-[26px] font-semibold leading-none ${tones[tone]}`}>
        {value}
      </div>
      {sub && <div className="hud mt-1.5 text-[10.5px] text-mist/80">{sub}</div>}
    </div>
  );
}

export function Bar({ value, tone = "accent" }: { value: number; tone?: string }) {
  const colors: Record<string, string> = {
    accent: "bg-accent",
    good: "bg-good",
    warn: "bg-warn",
    bad: "bg-bad",
  };
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
      <div
        className={`h-full rounded-full ${colors[tone] ?? colors.accent}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}
