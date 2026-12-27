export const config = { runtime: "edge" };

// Random, so nothing on the way can compress it.
const body = crypto.getRandomValues(new Uint8Array(10_000));

export default () => new Response(body, { headers: { "content-type": "application/octet-stream" } });
