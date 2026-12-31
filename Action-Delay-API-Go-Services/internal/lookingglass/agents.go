package lookingglass

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"net/url"
	"strings"
	"text/template"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/labstack/echo/v4"

	"action-delay-services/internal/buildinfo"
)

// The files programs look for: how to use the site, where its interfaces are, and what they take.
// Everything here describes something that works. The site has no sign-in, so there is no OAuth
// metadata, and /.well-known/oauth-protected-resource has to stay a 404: clients read it to find
// out whether they need one.

const (
	skillName        = "check-site-worldwide"
	skillDescription = "Check whether a public site is up, how fast it answers, or what its DNS says, from about 60 places around the world at once, with Probe's free HTTP, DNS and ping checks. Use for questions such as is it down for everyone, is it slow in one region, or has a DNS change spread."
	typeMarkdown     = "text/markdown"
	typeServerCard   = "application/mcp-server-card+json"
)

// links go out with every page, so that a program that asks for any of them finds the rest.
var links = strings.Join([]string{
	`</.well-known/api-catalog>; rel="api-catalog"`,
	`</.well-known/ai-catalog.json>; rel="ai-catalog"`,
	`</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"`,
	`</api>; rel="service-doc"; type="text/html"`,
	`</llms.txt>; rel="describedby"; type="text/plain"`,
	`</sitemap.xml>; rel="sitemap"; type="application/xml"`,
}, ", ")

func wantsMarkdown(r *http.Request) bool {
	return strings.Contains(r.Header.Get("Accept"), typeMarkdown)
}

func writeMarkdown(c echo.Context, body string) error {
	return c.Blob(http.StatusOK, typeMarkdown+"; charset=utf-8", []byte(body))
}

// addAgents serves all of it. home is what the home page is in Markdown: the guide, and before it
// where to search, as the pages say in their head.
func (s *Service) addAgents(e *echo.Echo, p page) (home string, err error) {
	files, err := fs.Sub(webFiles, "web/agents")
	if err != nil {
		return "", err
	}
	templates, err := template.New("").Funcs(template.FuncMap{"join": strings.Join}).ParseFS(files, "*")
	if err != nil {
		return "", err
	}
	texts := map[string]string{}
	for _, name := range []string{"llms.txt", "SKILL.md", "auth.md"} {
		var b strings.Builder
		if err := templates.ExecuteTemplate(&b, name, p); err != nil {
			return "", err
		}
		texts[name] = b.String()
	}

	// Any site may read these: they say nothing about the visitor and start nothing
	open := func(path, kind string, body []byte) {
		e.GET(path, func(c echo.Context) error {
			c.Response().Header().Set("Access-Control-Allow-Origin", "*")
			c.Response().Header().Set("Cache-Control", "public, max-age=3600")
			return c.Blob(http.StatusOK, kind, body)
		})
	}
	plain := "text/plain; charset=utf-8"
	open("/llms.txt", plain, []byte(texts["llms.txt"]))
	open("/auth.md", typeMarkdown+"; charset=utf-8", []byte(texts["auth.md"]))
	open("/robots.txt", plain, []byte(robots(s.publicURL)))
	open("/sitemap.xml", "application/xml; charset=utf-8", []byte(sitemap(s.publicURL)))
	skillPath := "/.well-known/agent-skills/" + skillName + "/SKILL.md"
	open(skillPath, typeMarkdown+"; charset=utf-8", []byte(texts["SKILL.md"]))

	digest := sha256.Sum256([]byte(texts["SKILL.md"]))
	description, err := openAPI(s.publicURL)
	if err != nil {
		return "", err
	}
	for _, f := range []struct {
		path, kind string
		body       any
	}{
		{"/openapi.json", "application/vnd.oai.openapi+json", description},
		{"/mcp/server-card", typeServerCard, serverCard(s.publicURL)},
		{"/.well-known/ai-catalog.json", "application/ai-catalog+json", aiCatalog(s.publicURL, skillPath)},
		{"/.well-known/api-catalog", `application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"`, apiCatalog(s.publicURL)},
		{"/.well-known/agent-card.json", "application/a2a-agent-card+json", agentCard(s.publicURL)},
		{"/.well-known/poppy.json", "application/json", personalAgents(s.publicURL)},
		{"/.well-known/agent-skills/index.json", "application/json", map[string]any{
			"$schema": "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
			"skills": []any{map[string]any{"name": skillName, "type": "skill-md", "description": skillDescription,
				"url": s.publicURL + skillPath, "digest": "sha256:" + hex.EncodeToString(digest[:])}},
		}},
	} {
		body, err := json.MarshalIndent(f.body, "", "  ")
		if err != nil {
			return "", err
		}
		open(f.path, f.kind, append(body, '\n'))
	}
	e.GET("/.well-known/search", func(c echo.Context) error {
		h := c.Response().Header()
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Accept-Query", "application/x-www-form-urlencoded")
		h.Set("Cache-Control", "no-store") // the zone's cache ignores the query
		return writeMarkdown(c, s.search(texts["llms.txt"], c.QueryParam("q")))
	})
	return fmt.Sprintf("---\ntitle: %q\ndescription: %q\nurl: %q\nagent:\n  instructions: %q\n  endpoint: %q\n  method: \"GET\"\n---\n\n",
		"Probe", shortDescription, s.publicURL+"/", searchInstructions, s.publicURL+"/.well-known/search?q={query}") + texts["llms.txt"], nil
}

// robots has the same policy as delay.chaika.me: everything is public, and a GET never starts a
// check. Shared results keep themselves out of search engines with X-Robots-Tag.
func robots(site string) string {
	crawlers := []string{"OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "Amzn-SearchBot", "DuckAssistBot", "Meta-WebIndexer",
		"GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent",
		"ChatGPT-User", "Claude-User", "Perplexity-User", "Amzn-User", "Meta-ExternalFetcher", "MistralAI-User"}
	policy := "Allow: /\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\n\n"
	return "# Probe: everything here is public. A guide for programs is at /llms.txt\n\n" +
		"User-agent: *\n" + policy + "User-agent: " + strings.Join(crawlers, "\nUser-agent: ") + "\n" + policy +
		"Sitemap: " + site + "/sitemap.xml\nAgentmap: " + site + "/.well-known/ai-catalog.json\n"
}

func sitemap(site string) string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>` + site + `/</loc></url>
<url><loc>` + site + `/about</loc></url>
<url><loc>` + site + `/api</loc></url>
</urlset>
`
}

func hostOf(site string) string {
	u, err := url.Parse(site)
	if err != nil {
		return site
	}
	return u.Host
}

const searchInstructions = "Use this search to find places checks run from, and how to run checks from your own code. Results are Markdown. The guide for programs is at /llms.txt."

const shortDescription = "HTTP, DNS and ping checks of any public site from about 60 places worldwide. Free, no sign-in."

func serverCard(site string) any {
	labels := strings.Split(hostOf(site), ".")
	for i, j := 0, len(labels)-1; i < j; i, j = i+1, j-1 {
		labels[i], labels[j] = labels[j], labels[i]
	}
	return map[string]any{
		"$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
		"name":    strings.Join(labels, ".") + "/probe", "version": buildinfo.Version, "title": "Probe",
		"description": shortDescription, "websiteUrl": site,
		"remotes": []any{map[string]any{"type": "streamable-http", "url": site + "/mcp"}},
	}
}

func aiCatalog(site, skillPath string) any {
	entry := func(kind, name, mediaType, path string, queries ...string) any {
		return map[string]any{"identifier": "urn:air:" + hostOf(site) + ":probe:" + kind, "displayName": name, "type": mediaType,
			"url": site + path, "representativeQueries": queries}
	}
	return map[string]any{
		"specVersion": "0.9",
		"host":        map[string]any{"displayName": "Probe"},
		"entries": []any{
			entry("mcp", "Probe MCP server", typeServerCard, "/mcp/server-card", "is this site down for everyone or only for me",
				"how fast does this URL answer from Asia", "has my DNS change reached the public resolvers", "ping a host from every continent"),
			entry("a2a", "Probe A2A agent", "application/a2a-agent-card+json", "/.well-known/agent-card.json", "check a site from around the world", "ping a host from Europe"),
			entry("api", "Probe API", "application/vnd.oai.openapi+json", "/openapi.json", "run an HTTP check from many locations", "list the locations checks can run from"),
			entry("skill", "Probe skill", "application/agent-skills+md", skillPath, "how do I tell a regional outage from a global one", "how do I check whether a DNS change has spread"),
		},
	}
}

// apiCatalog is RFC 9727: each interface with its description and its documentation.
func apiCatalog(site string) any {
	link := func(path, kind string) []any { return []any{map[string]any{"href": site + path, "type": kind}} }
	return map[string]any{"linkset": []any{
		map[string]any{"anchor": site + "/v1", "service-desc": link("/openapi.json", "application/vnd.oai.openapi+json"), "service-doc": link("/api", "text/html")},
		map[string]any{"anchor": site + "/mcp", "service-desc": link("/mcp/server-card", typeServerCard), "service-doc": link("/llms.txt", "text/plain")},
		map[string]any{"anchor": site + "/a2a", "service-desc": link("/.well-known/agent-card.json", "application/a2a-agent-card+json"), "service-doc": link("/llms.txt", "text/plain")},
	}}
}

// personalAgents is the Personal Agent Protocol's manifest, for a site without sign-in.
func personalAgents(site string) any {
	return map[string]any{
		"protocol_version": "1.0",
		"organization":     map[string]any{"name": "Probe", "domain": hostOf(site)},
		"apis": []any{
			map[string]any{"type": "mcp", "url": site + "/mcp", "description": shortDescription},
			map[string]any{"type": "openapi", "url": site + "/openapi.json", "description": shortDescription},
		},
		"web": map[string]any{},
	}
}

// requestSchema describes a check to programs: the fields one kind takes, or with no kind all of
// them. normalize has the last word; this is so that a caller gets it right the first time.
func requestSchema(kind string) map[string]any {
	oneOf := func(description string, values []string) map[string]any {
		return map[string]any{"type": "string", "enum": values, "default": values[0], "description": description}
	}
	var regions []string
	for _, r := range Regions {
		regions = append(regions, r.Code+" ("+r.Name+")")
	}
	targets := map[string]string{
		typeHTTP: "the URL to request, such as https://example.com/",
		typeDNS:  "the name to look up, such as example.com; with record PTR also a public IP address",
		typePing: "the host name or public IP address to ping",
	}
	target := targets[kind]
	if kind == "" {
		target = "for http, " + targets[typeHTTP] + "; for dns, " + targets[typeDNS] + "; for ping, " + targets[typePing]
	}
	fields := []struct {
		name  string
		kinds string
		value map[string]any
	}{
		{"locations", "http dns ping", map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "default": []string{"all"},
			"description": fmt.Sprintf(`Where to check from. Any of: "all" (every place, about 60), "spread" (%d places far apart, good for a first look), region codes %s, and location codes such as AMS.`, spreadSize, strings.Join(regions, ", "))}},
		{"method", "http", oneOf("The HTTP method.", Methods)},
		{"record", "dns", oneOf("The record type.", Records)},
		{"resolver", "dns", oneOf("The public resolver each location asks.", Resolvers)},
		{"packets", "ping", map[string]any{"type": "integer", "minimum": 1, "maximum": maxPackets, "default": defaultPackets, "description": "How many packets each location sends."}},
		{"ipVersion", "http ping", map[string]any{"type": "integer", "enum": []int{4, 6}, "description": "Leave out to let each location use either."}},
	}
	properties := map[string]any{"target": map[string]any{"type": "string", "maxLength": maxTargetLength, "description": strings.ToUpper(target[:1]) + target[1:] + "."}}
	required := []string{"target"}
	for _, f := range fields {
		if !strings.Contains(f.kinds, kind) {
			continue
		}
		if kind == "" && f.kinds != "http dns ping" {
			f.value["description"] = "For " + strings.ReplaceAll(f.kinds, " ", " and ") + ". " + f.value["description"].(string)
			delete(f.value, "default") // a default would be read as belonging to every type
		}
		properties[f.name] = f.value
	}
	if kind == "" {
		properties["type"] = map[string]any{"type": "string", "enum": []string{typeHTTP, typeDNS, typePing}}
		required = []string{"type", "target"}
	}
	return map[string]any{"type": "object", "properties": properties, "required": required, "additionalProperties": false}
}

// openAPI describes the JSON API. The answers' schemas come from the types that are sent.
func openAPI(site string) (any, error) {
	run, err := jsonschema.For[RunView](nil)
	if err != nil {
		return nil, err
	}
	location, err := jsonschema.For[Location](nil)
	if err != nil {
		return nil, err
	}
	for _, schema := range []*jsonschema.Schema{run, location} {
		loosen(schema)
	}
	ref := func(name string) any { return map[string]any{"$ref": "#/components/schemas/" + name} }
	object := func(properties map[string]any) any {
		return map[string]any{"type": "object", "properties": properties, "required": []string{keyOf(properties)}}
	}
	answer := func(description string, content map[string]any) any {
		return map[string]any{"description": description, "content": content}
	}
	failure := func(description string) any {
		return answer(description, map[string]any{"application/json": map[string]any{"schema": ref("Error")}})
	}
	result := answer("The check and what each location saw.", map[string]any{
		"application/json": map[string]any{"schema": object(map[string]any{"data": ref("Run")})},
		typeMarkdown:       map[string]any{"schema": map[string]any{"type": "string", "description": "The same as a short table, without headers."}},
		typeNDJSON: map[string]any{"schema": map[string]any{"type": "string",
			"description": `One JSON object a line: {"run": …} at the start, {"result": …} for each location as it finishes, and {"run": …} at the end.`}},
	})
	return map[string]any{
		"openapi": "3.1.0",
		"info": map[string]any{"title": "Probe", "version": "1", "summary": shortDescription,
			"description": "No key is needed. Limits are per IPv4 address or IPv6 /56 and are described at " + site + "/about. The same checks are available over MCP at " + site + "/mcp and GraphQL at " + site + "/graphql."},
		"servers":  []any{map[string]any{"url": site}},
		"security": []any{},
		"paths": map[string]any{
			"/v1/probes": map[string]any{"post": map[string]any{
				"operationId": "runCheck", "summary": "Run a check and wait for every location",
				"description": "Usually takes a few seconds, and at most about 40. The same check again within " + fmt.Sprint(int(reuseFor.Seconds())) + " seconds gives the earlier result.",
				"requestBody": map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{
					"schema": ref("Check"), "example": map[string]any{"type": "http", "target": "https://example.com/", "locations": []string{"spread"}}}}},
				"responses": map[string]any{"200": result, "400": failure("The message says what to change."), "403": failure("The target is on the block list."),
					"409": failure("A location named by its code cannot run this check now."), "429": failure("A limit was reached; wait for Retry-After seconds."),
					"503": failure("The queue is full, or checks are turned off.")},
			}},
			"/v1/probes/{id}": map[string]any{"get": map[string]any{
				"operationId": "getResult", "summary": "Read a result again", "description": "Results are kept for an hour.",
				"parameters": []any{map[string]any{"name": "id", "in": "path", "required": true, "schema": map[string]any{"type": "string"}}},
				"responses":  map[string]any{"200": result, "404": failure("The result is gone.")},
			}},
			"/v1/locations": map[string]any{"get": map[string]any{
				"operationId": "listLocations", "summary": "List the locations",
				"responses": map[string]any{"200": answer("Every location, and whether it can take checks now.", map[string]any{"application/json": map[string]any{
					"schema": object(map[string]any{"data": map[string]any{"type": "array", "items": ref("Location")}})}})},
			}},
		},
		"components": map[string]any{"schemas": map[string]any{
			"Check": requestSchema(""), "Run": run, "Location": location,
			"Error": object(map[string]any{"error": map[string]any{"type": "object", "required": []string{"code", "message"}, "properties": map[string]any{
				"code":       map[string]any{"type": "string", "description": "Stable, for programs."},
				"message":    map[string]any{"type": "string"},
				"retryAfter": map[string]any{"type": "integer", "description": "Seconds to wait before trying again."},
			}}}),
		}},
	}, nil
}

func keyOf(m map[string]any) string {
	for k := range m {
		return k
	}
	return ""
}

// loosen allows fields that are not described yet, so that adding one breaks nobody.
func loosen(s *jsonschema.Schema) {
	if s == nil {
		return
	}
	s.AdditionalProperties = nil
	loosen(s.Items)
	for _, p := range s.Properties {
		loosen(p)
	}
}

// search looks for every word of the query in the places and in the parts of the guide.
func (s *Service) search(guide, query string) string {
	query = clip(strings.Join(strings.Fields(query), " "), 200)
	words := strings.Fields(strings.ToLower(query))
	matches := func(text string) bool {
		text = strings.ToLower(text)
		for _, w := range words {
			if !strings.Contains(text, w) {
				return false
			}
		}
		return len(words) > 0
	}
	var b strings.Builder
	fmt.Fprintf(&b, "# Search results\n\nFor %q on %s\n", query, s.publicURL)
	var places []Location
	for _, l := range s.fleet.Locations() {
		if matches(l.Code + " " + l.Name + " " + regionName(l.Region) + " " + l.Provider) {
			places = append(places, l)
		}
	}
	if len(places) > 0 {
		b.WriteString("\n## Places\n\n" + placesTable(places))
	}
	found := len(places)
	for _, part := range strings.Split(guide, "\n## ")[1:] {
		if matches(part) {
			found++
			b.WriteString("\n## " + strings.TrimSpace(part) + "\n")
		}
	}
	if found == 0 {
		b.WriteString("\nNothing matched. Try a city, a country, a region, a hosting provider, or a word such as dns or limits. The whole guide is at " + s.publicURL + "/llms.txt\n")
	}
	return b.String()
}

func regionName(code string) string {
	for _, r := range Regions {
		if r.Code == code {
			return r.Name
		}
	}
	return code
}

func placesTable(places []Location) string {
	var b bytes.Buffer
	b.WriteString("| Code | Place | Region | Hosted by | IPv6 | Can take checks now |\n|---|---|---|---|---|---|\n")
	yes := map[bool]string{true: "yes", false: "no"}
	for _, l := range places {
		fmt.Fprintf(&b, "| %s | %s | %s | %s | %s | %s |\n", l.Code, cell(l.Name), l.Region, cell(l.Provider), yes[l.IPv6], yes[l.Available])
	}
	return b.String()
}

// cell makes text safe in a table: what a checked site says must not be able to end the row or
// pass for a part of the page.
func cell(text string) string {
	text = strings.Join(strings.Fields(text), " ")
	return strings.NewReplacer(`\`, `\\`, "|", `\|`, "`", "'", "<", "&lt;", "[", `\[`).Replace(clip(text, 300))
}

// markdown is a run for reading: one row a place, failures first and then by time, no headers.
func (s *Service) markdown(run *Run) string {
	v := s.view(run)
	names := map[string]string{}
	for _, l := range run.Locations {
		names[l.Code] = l.Name
	}
	title := map[string]string{typeHTTP: v.Method, typeDNS: v.Record + " records of", typePing: "Ping"}[v.Type] + " " + v.Target
	var b strings.Builder
	fmt.Fprintf(&b, "# %s\n\n", cell(title))
	if v.Type == typeDNS {
		fmt.Fprintf(&b, "Asked of %s. ", v.Resolver)
	}
	fmt.Fprintf(&b, "Checked at %s. Link, until %s: %s\n\n", v.CreatedAt.Format("2006-01-02 15:04:05 UTC"), v.ExpiresAt.Format("15:04 UTC"), v.URL)
	sum := v.Summary
	fmt.Fprintf(&b, "%d of %d places got an answer, %d did not.", sum.OK, sum.Locations, sum.Failed)
	if waiting := sum.Locations - sum.OK - sum.Failed; waiting > 0 {
		fmt.Fprintf(&b, " %d have not finished yet; ask again in a few seconds.", waiting)
	}
	if sum.OK > 0 {
		fmt.Fprintf(&b, " Fastest %s, median %s, slowest %s.", milliseconds(sum.Fastest), milliseconds(sum.Median), milliseconds(sum.Slowest))
	}
	what := map[string]string{typeHTTP: "First byte", typeDNS: "Answer time", typePing: "Average"}[v.Type]
	fmt.Fprintf(&b, "\n\n| Place | %s | Result |\n|---|---|---|\n", what)
	for _, r := range sorted(v.Results) {
		took := "-"
		if r.Status == statusOK {
			took = milliseconds(r.Ms)
		}
		fmt.Fprintf(&b, "| %s, %s | %s | %s |\n", r.Location, cell(names[r.Location]), took, cell(r.outcome()))
	}
	return b.String()
}
