// How fast each Workers AI model answers and how often it fails, over the last 24 hours. Used by /ai and the model pages.

import { graphql, timeArgs } from "./graphql";
import { cached } from "./history";
import { middle } from "./middle";

const DAY = 24 * 60 * 60 * 1000;

export interface AiStats {
  median: number | null;
  p90: number | null;
  /** Output tokens over the whole wait, so the first-token delay counts. Null for models that don't write text. */
  tokensPerSecond: number | null;
  requests: number;
  failed: number;
}

interface Probe { jobName: string; outcome: string; count: number; medianResponseLatency: number; p90ResponseLatency: number }
interface Run { jobName: string; medianRunLength: number }

const byJob = <T extends { jobName: string }>(points: T[]) => Map.groupBy(points, (p) => p.jobName.toLowerCase());

/** Keyed by lower-case job name. Empty when the figures can't be read. */
export async function aiStats(): Promise<Record<string, AiStats>> {
  const stats = await cached<Record<string, AiStats>>("ai-stats", async () => {
    const day = timeArgs(Date.now() - DAY, Date.now());
    // Single requests, timeouts included: the API error counts leave timeouts out. An AI job's run length is its output tokens.
    const data = await graphql<{ probes: { points: Probe[] }; runs: { points: Run[] } }>(`{
      probes: aiProbes(${day}, maxPoints: 48) { points { jobName outcome count medianResponseLatency p90ResponseLatency } }
      runs: ai(${day}, maxPoints: 48) { points { jobName medianRunLength } }
    }`);
    const runs = byJob(data.runs.points);
    return Object.fromEntries([...byJob(data.probes.points)].map(([name, points]) => {
      const answered = points.filter((p) => p.outcome === "deployed");
      const total = (list: Probe[]) => list.reduce((sum, p) => sum + p.count, 0);
      const median = answered.length ? middle(answered.map((p) => p.medianResponseLatency)) : null;
      const tokens = middle((runs.get(name) ?? [{ medianRunLength: 0 }]).map((r) => r.medianRunLength));
      return [name, {
        median,
        p90: answered.length ? middle(answered.map((p) => p.p90ResponseLatency)) : null,
        tokensPerSecond: tokens && median ? (tokens / median) * 1000 : null,
        requests: total(points),
        failed: total(points) - total(answered),
      }];
    }));
  });
  return stats ?? {};
}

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
  { name: "Text", note: "Up to 100 tokens in reply to a ~20-word prompt. Speed is over the whole wait, first token included.", match: /100 (output )?tokens/i },
  { name: "Embeddings and reranking", note: "One ~20-word paragraph each; the reranker scores two passages against a query.", match: /^(embeds|scores)/i },
  { name: "Translation", match: /^translates/i },
  { name: "Classify and extract", match: /^(answers|extracts|sentiment|safety|classifies|detects)/i },
  { name: "Other", match: /^/ },
];

/** The order groups are shown in: the most compared first. */
export const AI_TASK_ORDER = ["Text", "Embeddings and reranking", "Classify and extract", "Speech", "Images", "Translation", "Other"];

export const aiTask = (description: string | undefined) => AI_TASKS.find((t) => t.match.test(description ?? ""))!;

/** The share of requests that failed, as text: "0%", "<0.1%", "2.8%". */
export function failedShare({ failed, requests }: AiStats): string {
  if (!failed || !requests) return "0%";
  const percent = (failed / requests) * 100;
  return percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

/** Failing often enough to notice, or to avoid the model. */
export function failureLevel({ failed, requests }: AiStats): "good" | "elevated" | "bad" {
  const share = requests ? failed / requests : 0;
  return share >= 0.05 ? "bad" : share >= 0.01 ? "elevated" : "good";
}
