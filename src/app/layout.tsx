import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = {
  title: "OMR Scan Pro · On-device 100-MCQ sheet reader",
  description:
    "Cross-platform mobile OMR scanner for Grade 10 Mathematics: live corner detection, on-device OpenCV bubble extraction, offline database with cloud sync, verification UI and CSV/PDF export.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink text-chalk antialiased">
        <div className="pointer-events-none fixed inset-0 grid-bg opacity-60" />
        <div
          className="pointer-events-none fixed inset-x-0 top-0 h-[420px]"
          style={{
            background:
              "radial-gradient(900px 320px at 22% -10%, rgba(34,211,238,0.16), transparent 70%), radial-gradient(700px 300px at 82% -20%, rgba(56,189,248,0.12), transparent 70%)",
          }}
        />
        <div className="relative">
          <Nav />
          <main className="mx-auto w-full max-w-[1400px] px-4 pb-24 pt-6 sm:px-6">
            {children}
          </main>
          <footer className="mx-auto w-full max-w-[1400px] px-4 pb-10 text-xs text-mist/70 sm:px-6">
            <div className="hud flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <span>
                OMR Scan Pro · by{" "}
                <a
                  href="https://github.com/gangalapudibhasker/omr-reader"
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:underline"
                >
                  gangalapudibhasker/omr-reader
                </a>{" "}
                · gangalapudi.bhasker@gmail.com · Android app in{" "}
                <span className="text-accent">/mobile</span> · docs in{" "}
                <span className="text-accent">/docs</span>
              </span>
              <span>APME Class X · A4 · 100 MCQ · 4 options · 150 dpi</span>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
