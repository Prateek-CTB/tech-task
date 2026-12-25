import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Shell } from "../components/shell";
import { loadData } from "../lib/db";
import { dataProblems, moment, rating } from "../lib/format";
import { buildReport, parseFilters, sydneyToday } from "../lib/report";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guest reviews · Azzurro Hotels",
  description: "Booking.com guest reviews for four Azzurro Hotels properties",
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f4f6f9" }, { media: "(prefers-color-scheme: dark)", color: "#0b0e13" }],
};

// Every page shows live data and today's date.
export const dynamic = "force-dynamic";

// Runs before the first paint, so the page never flashes in the wrong theme.
const DISPLAY = `(function(){var d=document.documentElement.dataset,s={};try{s=localStorage}catch(e){}
d.theme=s.theme||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");if(s.sidebar)d.sidebar=s.sidebar})()`;

function sidebarFacts() {
  try {
    const data = loadData();
    if (!data) return { scores: [], updated: null, stale: true, demo: false };
    const today = sydneyToday();
    const r = buildReport(data.reviews, parseFilters({}, today), today);
    const updated = data.updates.map((u) => u.lastSuccess).filter((s) => s !== null).sort().at(-1);
    return {
      scores: [{ slug: "", name: "All properties", score: rating(r.fourWeeks.average) },
        ...r.properties.map((p) => ({ slug: p.slug, name: p.name, score: rating(p.fourWeeks.average) }))],
      updated: updated ? moment(updated) : null,
      stale: !data.demoUntil && dataProblems(data.updates, Date.now()).length > 0,
      demo: data.demoUntil !== null,
    };
  } catch {
    // The page itself reports the problem and offers to try again (error.tsx).
    return { scores: [], updated: null, stale: true, demo: false };
  }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU" className={GeistSans.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: DISPLAY }} /></head>
      <body><Suspense><Shell {...sidebarFacts()}>{children}</Shell></Suspense></body>
    </html>
  );
}
