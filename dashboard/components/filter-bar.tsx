"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { PROPERTIES, TOPICS, type Filters } from "../lib/report";

function useFilterUpdate() {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    start(() => router.replace(`?${next}`, { scroll: false }));
  };
  return [update, pending] as const;
}

export function PeriodFilters({ filters, today }: { filters: Filters; today: string }) {
  const [update, pending] = useFilterUpdate();
  return (
    <div className="filters" aria-busy={pending}>
      <label>Dates
        <select value={filters.range} onChange={(e) => update(e.target.value === "custom"
          ? { range: "custom", from: filters.from, to: filters.to } : { range: e.target.value, from: "", to: "" })}>
          <option value="4">Last 4 weeks</option>
          <option value="12">Last 12 weeks</option>
          <option value="26">Last 6 months</option>
          <option value="custom">Choose dates…</option>
        </select>
      </label>
      {filters.range === "custom" && (
        <>
          <label>From
            <input type="date" defaultValue={filters.from} max={today}
              onChange={(e) => e.target.value && update({ from: e.target.value })} />
          </label>
          <label>To
            <input type="date" defaultValue={filters.to} max={today}
              onChange={(e) => e.target.value && update({ to: e.target.value })} />
          </label>
        </>
      )}
      <label>Property
        <select value={filters.property} onChange={(e) => update({ property: e.target.value })}>
          <option value="">All properties</option>
          {Object.entries(PROPERTIES).map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
        </select>
      </label>
    </div>
  );
}

export function FeedFilters({ filters }: { filters: Filters }) {
  const [update, pending] = useFilterUpdate();
  return (
    <div className="filters" aria-busy={pending}>
      <label>Show
        <select value={filters.mood} onChange={(e) => update({ mood: e.target.value === "all" ? "" : e.target.value })}>
          <option value="all">All reviews</option>
          <option value="negative">Negative (below 7)</option>
          <option value="positive">Positive (7 and above)</option>
        </select>
      </label>
      <label>Topic
        <select value={filters.topic} onChange={(e) => update({ topic: e.target.value })}>
          <option value="">Any topic</option>
          {TOPICS.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
    </div>
  );
}
