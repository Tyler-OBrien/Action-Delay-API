// The files programs look for under /.well-known/, and the MCP server's card. Answered from the middleware, since
// none of them is a page.

import { forSite, isMain, PROVIDER } from "../provider";
import { API_DOCS_URL, API_URL, MCP_URL, OPENAPI_URL, SITE_NAME, SITE_URL } from "../site";
import { SKILL_DESCRIPTION, SKILL_MD, SKILL_NAME } from "./docs";
import { MCP_VERSION, mcpResponse } from "./mcp";
import { searchResponse } from "./search";

const OPEN = { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" };

const json = (body: unknown, type: string) => new Response(JSON.stringify(body, null, 2), { headers: { ...OPEN, "content-type": type } });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const HOST = new URL(SITE_URL).host;

const SERVER_CARD = {
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: `${HOST.split(".").reverse().join(".")}/action-delay-api`,
  version: MCP_VERSION,
  title: SITE_NAME,
  description: isMain
    ? "How long Cloudflare configuration changes take to reach the edge, with history, plus response times of cloud platforms and Workers AI models. Read-only, no sign-in."
    : `How long ${PROVIDER} configuration changes take to go live, with history, plus response times of ${PROVIDER} services. Read-only, no sign-in.`,
  websiteUrl: SITE_URL,
  remotes: [{ type: "streamable-http", url: MCP_URL }],
};

const AI_CATALOG = {
  specVersion: "0.9",
  host: { displayName: SITE_NAME, identifier: `did:web:${HOST}` },
  entries: [
    {
      identifier: `urn:air:${HOST}:action-delay-api:mcp`,
      displayName: `${SITE_NAME} MCP server`,
      type: "application/mcp-server-card+json",
      url: `${MCP_URL}/server-card`,
      representativeQueries: forSite({
        cloudflare: [
          "how long does a Cloudflare DNS update take to propagate right now",
          "is Cloudflare Workers deployment slower than usual today",
          "how has Cloudflare cache purge delay changed over the last month",
          "which Workers AI models answer fastest",
        ],
        bunny: [
          "how long does a Bunny DNS update take to propagate right now",
          "is Bunny edge script deployment slower than usual today",
          "how has Bunny cache purge delay changed over the last month",
        ],
        google: [
          "how long does a Google Cloud DNS update take to propagate right now",
          "how long does a Google Cloud load balancer change take to go live",
          "how has Cloud Armor rule delay changed over the last month",
        ],
        aws: [
          "how long does a Route 53 update take to propagate right now",
          "how long does a CloudFront invalidation take",
          "how has AWS WAF rule delay changed over the last month",
        ],
        azure: [
          "how long does an Azure DNS update take to propagate right now",
          "how long does an Azure Front Door purge take",
          "how has Azure Front Door firewall rule delay changed over the last month",
        ],
        vercel: [
          "how long does a Vercel DNS update take to propagate right now",
          "how long does a Vercel cache purge take",
          "how has Vercel firewall rule delay changed over the last month",
        ],
        fastly: [
          "how long does a Fastly service update take to go live right now",
          "how long does a Fastly purge take",
          "how fast is Fastly Compute",
        ],
      }),
    },
    {
      identifier: `urn:air:${HOST}:action-delay-api:api`,
      displayName: `${SITE_NAME} API`,
      type: "application/vnd.oai.openapi+json",
      url: OPENAPI_URL,
      representativeQueries: ["list the monitored delay jobs", "get the median propagation delay of a job over a time range", "list the probe locations"],
    },
    {
      identifier: `urn:air:${HOST}:action-delay-api:skill`,
      displayName: `${SITE_NAME} skill`,
      type: "text/markdown",
      url: `${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`,
      representativeQueries: [`how do I query ${PROVIDER} propagation delay`, "which endpoint gives the delay history for one region"],
    },
  ],
};

/** RFC 9727: where the API and its description are. */
const API_CATALOG = {
  linkset: [
    {
      anchor: API_URL,
      "service-desc": [{ href: OPENAPI_URL, type: "application/json" }],
      "service-doc": [{ href: API_DOCS_URL, type: "text/html" }, { href: `${SITE_URL}/llms-full.txt`, type: "text/plain" }],
      status: [{ href: `${API_URL}/health`, type: "application/json" }],
    },
    {
      anchor: MCP_URL,
      "service-desc": [{ href: `${MCP_URL}/server-card`, type: "application/mcp-server-card+json" }],
      "service-doc": [{ href: `${SITE_URL}/llms.txt`, type: "text/plain" }],
    },
  ],
};

/** The response for one of these paths, or null when the path is not one of them. */
export async function agentRoute(request: Request, url: URL): Promise<Response | null> {
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/mcp") return mcpResponse(request);
  if (path !== "/mcp/server-card" && !path.startsWith("/.well-known/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  switch (path) {
    case "/mcp/server-card":
      return json(SERVER_CARD, "application/mcp-server-card+json");
    case "/.well-known/ai-catalog.json":
      return json(AI_CATALOG, "application/ai-catalog+json");
    case "/.well-known/api-catalog":
      return new Response(JSON.stringify(API_CATALOG, null, 2), {
        headers: { ...OPEN, "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"', link: `<${SITE_URL}/.well-known/api-catalog>; rel="api-catalog"` },
      });
    case "/.well-known/search":
      return searchResponse(url);
    case "/.well-known/agent-skills/index.json":
      return json(
        {
          $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
          skills: [
            { name: SKILL_NAME, type: "skill-md", description: SKILL_DESCRIPTION, url: `${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`, digest: `sha256:${await sha256(SKILL_MD)}` },
          ],
        },
        "application/json"
      );
    case `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`:
      return new Response(SKILL_MD, { headers: { ...OPEN, "content-type": "text/markdown; charset=utf-8" } });
    default:
      return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
