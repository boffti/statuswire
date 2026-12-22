// What the feed service sends for an incident, stage by stage, so the alerts section shows its real messages.
// ponytail: headline, state, duration and the webhook body are copied from statuswire-feeds lib/alerts.ts (alertBody),
// which is another repository. Change them together. The public feed has no impact, components or related incidents,
// so those stay empty here, as they do in a real message when a vendor gives none.
import type { Past } from "./feed.ts";

export type Vendor = { id: string; name: string; page: string };
export type Stage = { kind: "opened" | "updated" | "resolved"; phase: string; text: string; at: number; start: number; end: number | null; timeline: { word: string; at: number }[] };

const STATES: [RegExp, string, string][] = [
  [/^investigating$/i, "Investigating", "#D92D20"],
  [/^identified$/i, "Identified", "#DC6803"],
  [/^monitoring$/i, "Monitoring", "#2E90FA"],
  [/^resolved$/i, "Resolved", "#079455"],
];
export function state(phase: string): { word: string; color: string } {
  const hit = STATES.find(([re]) => re.test(phase.trim()));
  return hit ? { word: hit[1], color: hit[2] } : { word: phase.trim() || "Incident", color: "#667085" };
}

export function headline(name: string, e: Pick<Stage, "kind" | "phase">): string {
  if (e.kind === "opened") return `${name} is reporting an incident`;
  if (e.kind === "updated") return `${name} updated an incident: ${e.phase}`;
  return `${name} marked an incident resolved`;
}

export function duration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return [`${Math.floor(m / 60)} h`, m % 60 ? `${m % 60} min` : ""].filter(Boolean).join(" ");
  const h = Math.floor(m / 60);
  return [`${Math.floor(h / 24)} d`, h % 24 ? `${h % 24} h` : ""].filter(Boolean).join(" ");
}

// One message when the incident opens, one each time its phase changes, one when it resolves: an update that keeps the
// phase sends nothing. Empty unless there
// are two stages or more (one first seen resolved sends nothing), each with text, the last the vendor's own Resolved.
export function stages(e: Past): Stage[] {
  const steps = (e.updates ?? []).filter((u, k, all) => u.phase && (!k || u.phase.toLowerCase() !== all[k - 1].phase.toLowerCase()));
  if (steps.length < 2 || e.kind !== "incident" || e.state !== "ok" || !e.end || !/^resolved$/i.test(steps.at(-1)?.phase ?? "") || steps.some((u) => !u.text)) return [];
  const timeline = steps.map((u) => ({ word: state(u.phase).word, at: Date.parse(u.at) }));
  return steps.map((u, k) => {
    const last = k === steps.length - 1;
    return { kind: last ? "resolved" : k ? "updated" : "opened", phase: u.phase, text: u.text!.slice(0, 500), at: Date.parse(u.at), start: Date.parse(e.start), end: last ? Date.parse(e.end!) : null, timeline: timeline.slice(0, k + 1) };
  });
}

const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString());
export const webhook = (v: Vendor, e: Past, s: Stage, stop: string) => ({
  type: `incident.${s.kind}`,
  text: `${headline(v.name, s)}: ${e.title}`,
  vendor: { id: v.id, name: v.name, page: v.page },
  incident: { id: e.id, title: e.title, link: e.link, phase: s.phase, update: s.text, started_at: iso(s.start), ended_at: iso(s.end), impact: null, components: [], status: state(s.phase).word },
  at: iso(s.at),
  stop,
  related: [],
});
