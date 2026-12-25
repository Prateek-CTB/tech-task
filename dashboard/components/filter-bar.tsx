"use client";
// Filters are kept in the address, so a view can be bookmarked or shared.

import { Building2, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PROPERTIES, TOPICS, type Filters } from "../lib/report";

type Changes = Record<string, string>;

function useFilterUpdate() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const update = (changes: Changes) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    start(() => router.replace(next.size ? `${path}?${next}` : path, { scroll: false }));
  };
  return [update, pending] as const;
}

function Segments<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

const RANGES = [["4", "4 weeks"], ["12", "12 weeks"], ["26", "6 months"], ["custom", "Custom"]] as const;

export function RangeControl({ filters, today }: { filters: Filters; today: string }) {
  const [update, pending] = useFilterUpdate();
  return (
    <div className="range" aria-busy={pending}>
      <Segments label="Dates" value={filters.range} options={RANGES} onChange={(range) => update(range === "custom"
        ? { range, from: filters.from, to: filters.to } : { range: range === "12" ? "" : range, from: "", to: "" })} />
      {filters.range === "custom" && (
        <div className="dates">
          <label>From
            <input type="date" defaultValue={filters.from} max={today} onChange={(e) => e.target.value && update({ from: e.target.value })} />
          </label>
          <label>To
            <input type="date" defaultValue={filters.to} max={today} onChange={(e) => e.target.value && update({ to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

export function PropertySelect({ filters }: { filters: Filters }) {
  const [update, pending] = useFilterUpdate();
  return (
    <label className="field icon" aria-busy={pending}>
      <span className="sr-only">Property</span><Building2 size={16} aria-hidden />
      <select value={filters.property} onChange={(e) => update({ property: e.target.value })}>
        <option value="">All properties</option>
        {Object.entries(PROPERTIES).map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
      </select>
    </label>
  );
}

const MOODS = [["all", "All"], ["negative", "Negative"], ["positive", "Positive"]] as const;

export function ReviewFilters({ filters }: { filters: Filters }) {
  const [update, pending] = useFilterUpdate();
  const [text, setText] = useState(filters.q);
  const sent = useRef(filters.q);

  // Follow the address when it changes elsewhere, for example with the back button.
  useEffect(() => {
    if (filters.q !== sent.current) {
      sent.current = filters.q;
      setText(filters.q);
    }
  }, [filters.q]);

  // Search once typing pauses.
  useEffect(() => {
    const q = text.trim();
    if (q === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = q;
      update({ q });
    }, 300);
    return () => clearTimeout(timer);
  });

  const active = filters.q || filters.topic || filters.mood !== "all";
  return (
    <div className="card filters" role="search" aria-label="Filter reviews" aria-busy={pending}>
      <label className="field icon search">
        <span className="sr-only">Search reviews</span><Search size={16} aria-hidden />
        <input type="search" value={text} placeholder="Search, for example air conditioning" maxLength={100}
          onChange={(e) => setText(e.target.value)} />
      </label>
      <Segments label="Score" value={filters.mood} options={MOODS} onChange={(mood) => update({ mood: mood === "all" ? "" : mood })} />
      <label className="field"><span className="sr-only">Topic</span>
        <select value={filters.topic} onChange={(e) => update({ topic: e.target.value })}>
          <option value="">Any topic</option>
          {TOPICS.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <label className="field"><span className="sr-only">Sort by</span>
        <select value={filters.sort} onChange={(e) => update({ sort: e.target.value === "newest" ? "" : e.target.value })}>
          <option value="newest">Newest first</option>
          <option value="lowest">Lowest score first</option>
          <option value="highest">Highest score first</option>
        </select>
      </label>
      {active && (
        <button type="button" className="clear" onClick={() => {
          sent.current = "";
          setText("");
          update({ q: "", topic: "", mood: "" });
        }}><X size={16} aria-hidden />Clear</button>
      )}
    </div>
  );
}
