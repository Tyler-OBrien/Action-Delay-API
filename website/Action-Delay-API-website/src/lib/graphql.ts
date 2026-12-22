// Fixed, server-written queries to adp-proxy. Anything a visitor can shape goes through /api/compare instead,
// which validates it. Values spliced into a query here must come from our own lists or JSON.stringify.

import { graphqlEndpoint } from "./compare/runtime";

export const timeArgs = (from: number, to: number) =>
  `from:"${new Date(from).toISOString()}", to:"${new Date(to).toISOString()}"`;

export async function graphql<T>(query: string, timeout = 6000): Promise<T> {
  const response = await fetch(graphqlEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body: any = await response.json();
  if (body.errors?.length) throw new Error(body.errors[0].message);
  return body.data;
}
