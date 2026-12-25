"use client";
// The frame around every screen: sidebar, top bar and, on phones, a tab bar.

import { Building2, Database, FileText, LayoutDashboard, MessageSquareText, Moon, PanelLeft, Sun, Tags, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

const PAGES: { path: string; label: string; short: string; icon: LucideIcon; byProperty?: boolean; phone?: boolean }[] = [
  { path: "/", label: "Overview", short: "Overview", icon: LayoutDashboard, byProperty: true },
  { path: "/properties", label: "Properties", short: "Properties", icon: Building2 },
  { path: "/topics", label: "Topics", short: "Topics", icon: Tags, byProperty: true },
  { path: "/reviews", label: "Reviews", short: "Reviews", icon: MessageSquareText, byProperty: true },
  // Left out of the phone tab bar, which has no room for a sixth tab. The Overview links to it.
  { path: "/report", label: "Weekly report", short: "Report", icon: FileText, byProperty: true, phone: false },
  { path: "/data", label: "Data status", short: "Data", icon: Database },
];

/** Saves a display choice on this device. app/layout.tsx applies it before the page is first drawn. */
function remember(name: "theme" | "sidebar", value: string) {
  document.documentElement.dataset[name] = value;
  try {
    localStorage.setItem(name, value);
  } catch { /* private browsing: the choice lasts until the page is reloaded */ }
}

export function Shell({ scores, updated, stale, fixed, children }: {
  scores: { slug: string; name: string; score: string }[]; updated: string | null; stale: boolean; fixed: boolean; children: ReactNode;
}) {
  const path = usePathname();
  const params = useSearchParams();
  const page = PAGES.find((p) => p.path === path);
  const property = params.get("property") ?? "";
  const freshness = fixed ? "Reviews from Booking.com" : stale ? "Some reviews may be missing" : "Reviews are up to date";
  const chosen = page?.byProperty ? scores.find((s) => s.slug && s.slug === property) : undefined;

  /** Dates and property carry over between screens; search and topic filters don't. */
  const to = (target: string, slug = property) => {
    const next = new URLSearchParams();
    for (const key of ["range", "from", "to"]) if (params.get(key)) next.set(key, params.get(key)!);
    if (slug) next.set("property", slug);
    return next.size ? `${target}?${next}` : target;
  };

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar">
        <Link href="/" className="brand" title="Azzurro Hotels">
          <span className="mark" aria-hidden>A</span>
          <span className="wide"><b>Azzurro Hotels</b><small>Guest reviews</small></span>
        </Link>
        <nav aria-label="Main">
          {PAGES.map(({ path: target, label, icon: Icon }) => (
            <Link key={target} href={to(target)} title={label} aria-current={path === target ? "page" : undefined}>
              <Icon size={18} aria-hidden /><span className="wide">{label}</span>
            </Link>
          ))}
        </nav>
        <nav aria-label="Property" className="scopes">
          <p className="wide">Property <span>4-week score</span></p>
          {scores.map((s) => (
            <Link key={s.slug} href={to(page?.byProperty ? path : "/", s.slug)} title={`${s.name}: ${s.score}`}
              aria-current={page?.byProperty && (chosen?.slug ?? "") === s.slug ? "true" : undefined}>
              <span className="wide">{s.name}</span><b>{s.score}</b>
            </Link>
          ))}
        </nav>
        <Link href={to("/data")} className={stale ? "fresh stale" : "fresh"} title={freshness}>
          <i aria-hidden />
          <span className="wide">{freshness}
            {updated && <small>{fixed ? "Last synced" : "Updated"} {updated}</small>}</span>
        </Link>
      </aside>

      <div className="panel">
        <header className="topbar">
          <button type="button" className="icon-button collapse" aria-label="Show or hide the sidebar labels"
            onClick={() => remember("sidebar", document.documentElement.dataset.sidebar === "narrow" ? "full" : "narrow")}>
            <PanelLeft size={18} aria-hidden />
          </button>
          <Link href="/" className="mark small" aria-label="Azzurro Hotels guest reviews, overview">A</Link>
          <nav aria-label="Breadcrumb">
            <ol>
              <li>Guest reviews</li>
              {page && <li aria-current={chosen ? undefined : "page"}>{page.label}</li>}
              {chosen && <li aria-current="page">{chosen.name}</li>}
            </ol>
          </nav>
          <button type="button" className="icon-button theme" aria-label="Switch between light and dark"
            onClick={() => remember("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark")}>
            <Sun size={18} aria-hidden /><Moon size={18} aria-hidden />
          </button>
        </header>
        <main id="main" tabIndex={-1}>{children}</main>
      </div>

      <nav aria-label="Main" className="tabbar">
        {PAGES.filter((p) => p.phone !== false).map(({ path: target, short, icon: Icon }) => (
          <Link key={target} href={to(target)} aria-current={path === target ? "page" : undefined}>
            <Icon size={20} aria-hidden />{short}
          </Link>
        ))}
      </nav>
    </div>
  );
}
