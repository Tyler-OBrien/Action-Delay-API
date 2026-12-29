// How each Workers AI model is doing next to its own usual time, for /ai. Models aren't ranked by speed: a better one is slower by nature.

import { graphql, timeArgs } from "./graphql";
import { cached } from "./history";
import { middle } from "./middle";

const HALF_HOUR = 30 * 60_000, DAY = 48 * HALF_HOUR, WEEK = 7 * DAY;

/** Failing: this share of requests or more, and a few of them, since the newest half hour may have just begun. */
const FAILING = 0.05, FAILING_FEW = 3;
/** Slow: the typical answer takes longer than nine in ten usually do, and at least this much longer than usual. */
const SLOW_BY_MS = 500;

export type AiState = "good" | "slow" | "failing";

export interface AiProbe { time: string; jobName: string; outcome: string; count: number; medianResponseLatency: number; p90ResponseLatency: number }

export interface AiSpan {
  /** Null when nothing was answered. */
  median: number | null;
  requests: number;
  failed: number;
  /** Null when nothing was asked. */
  state: AiState | null;
}

export interface AiModel {
  /** The typical time over the last week. */
  usual: number | null;
  /** The last hour, or a little less. */
  now: AiSpan;
  /** The last 24 hours in half hours, oldest first. */
  day: AiSpan[];
  /** Nine in ten answers of the last 24 hours came within this. */
  p90: number | null;
  requests: number;
  /** Failed requests in the last 24 hours, by what happened. */
  timeouts: number;
  errors: number;
  /** The last 7 days in steps of two hours. */
  week: { median: number | null; failing: boolean }[];
}

const byJob = (points: AiProbe[]) => Map.groupBy(points, (p) => p.jobName.toLowerCase());
const answered = (points: AiProbe[]) => points.filter((p) => p.outcome === "deployed");
const total = (points: AiProbe[]) => points.reduce((sum, p) => sum + p.count, 0);
const middleOf = (points: AiProbe[], key: "medianResponseLatency" | "p90ResponseLatency") =>
  points.length ? middle(points.map((p) => p[key])) : null;

/** Every model by its lower-case job name. `day` is in half hours and `week` in longer steps, both up to `now`. */
export function readAiModels(day: AiProbe[], week: AiProbe[], now: number): Record<string, AiModel> {
  const last = Math.floor(now / HALF_HOUR), halfHours = Array.from({ length: 48 }, (_, i) => (last - 47 + i) * HALF_HOUR);
  const weekTimes = [...new Set(week.map((p) => p.time))].sort();
  const daily = byJob(day);
  return Object.fromEntries([...byJob(week)].map(([name, points]) => {
    const usual = middleOf(answered(points), "medianResponseLatency"), usualP90 = middleOf(answered(points), "p90ResponseLatency");
    const span = (list: AiProbe[]): AiSpan => {
      const requests = total(list), failed = requests - total(answered(list)), median = middleOf(answered(list), "medianResponseLatency");
      const slow = median !== null && usual !== null && usualP90 !== null && median > usualP90 && median >= usual + SLOW_BY_MS;
      return { median, requests, failed, state: !requests ? null : failed >= FAILING_FEW && failed / requests >= FAILING ? "failing" : slow ? "slow" : "good" };
    };
    const today = daily.get(name) ?? [];
    const at = Map.groupBy(today, (p) => Date.parse(p.time)), steps = Map.groupBy(points, (p) => p.time);
    return [name, {
      usual,
      now: span(halfHours.slice(-2).flatMap((time) => at.get(time) ?? [])),
      day: halfHours.map((time) => span(at.get(time) ?? [])),
      p90: middleOf(answered(today), "p90ResponseLatency"),
      requests: total(today),
      timeouts: total(today.filter((p) => p.outcome === "upstream_timeout")),
      errors: total(today.filter((p) => p.outcome !== "deployed" && p.outcome !== "upstream_timeout")),
      week: weekTimes.map((time) => {
        const { median, state } = span(steps.get(time) ?? []);
        return { median, failing: state === "failing" };
      }),
    }];
  }));
}

/** Empty when the figures can't be read. */
export async function aiModels(): Promise<Record<string, AiModel>> {
  const models = await cached<Record<string, AiModel>>("ai-models", async () => {
    const now = Date.now(), fields = "{ points { time jobName outcome count medianResponseLatency p90ResponseLatency } }";
    // Single requests, timeouts included: the API error counts leave timeouts out.
    const data = await graphql<Record<"day" | "week", { points: AiProbe[] }>>(`{
      day: aiProbes(${timeArgs(now - DAY, now)}, maxPoints: 48) ${fields}
      week: aiProbes(${timeArgs(now - WEEK, now)}, maxPoints: 84) ${fields}
    }`);
    return data.week.points.length ? readAiModels(data.day.points, data.week.points, now) : null;
  });
  return models ?? {};
}

/** One text model's output tokens over the whole wait, so the first-token delay counts. Null for models that don't write text. */
export async function tokensPerSecond(job: string): Promise<number | null> {
  const speed = await cached<{ value: number | null }>(`ai-tokens/${encodeURIComponent(job)}`, async () => {
    const args = `${timeArgs(Date.now() - DAY, Date.now())}, maxPoints: 48, jobName: [${JSON.stringify(job)}]`;
    // An AI job's run length is its output tokens.
    const { ai } = await graphql<{ ai: { points: { medianRunLength: number; medianAverageResponseLatency: number }[] } }>(
      `{ ai(${args}) { points { medianRunLength medianAverageResponseLatency } } }`);
    if (!ai.points.length) return null;
    const tokens = middle(ai.points.map((p) => p.medianRunLength)), time = middle(ai.points.map((p) => p.medianAverageResponseLatency));
    return { value: tokens > 1 && time ? (tokens / time) * 1000 : null };
  });
  return speed?.value ?? null;
}

/** The models in the row at the top of /ai, by how their name starts, in this order. */
export const AI_FEATURED = ["deepseek-", "glm-", "inkling-2-small"];

export interface AiTask {
  name: string;
  /** What every model in the group is asked to do; without one, each row says it. */
  note?: string;
  match: RegExp;
}

/** What a model is asked to do, read from its job description (AIJobConfigs.cs in Core). First match wins. */
export const AI_TASKS: AiTask[] = [
  { name: "Images", match: /photo|image/i },
  { name: "Speech", match: /speech/i },
  { name: "Text", note: "The whole reply to a ~20-word prompt, up to 100 tokens.", match: /100 (output )?tokens/i },
  { name: "Embeddings and reranking", note: "One ~20-word paragraph each; the reranker scores two passages against a query.", match: /^(embeds|scores)/i },
  { name: "Translation", match: /^translates/i },
  { name: "Classify and extract", match: /^(answers|extracts|sentiment|safety|classifies|detects)/i },
  { name: "Other", match: /^/ },
];

/** The order groups are shown in: the most compared first. */
export const AI_TASK_ORDER = ["Text", "Embeddings and reranking", "Classify and extract", "Speech", "Images", "Translation", "Other"];

export const aiTask = (description: string | undefined) => AI_TASKS.find((t) => t.match.test(description ?? ""))!;

/** A share as text: "0%", "<0.1%", "2.8%". */
export function shareText(part: number, whole: number): string {
  if (!part || !whole) return "0%";
  const percent = (part / whole) * 100;
  return percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}
