package lookingglass

import (
	"bytes"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"html/template"
	"io/fs"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

//go:embed web
var webFiles embed.FS

// WorkerUserAgent is what the workers send (publicUserAgent in their services/public.go).
const WorkerUserAgent = "ActionDelayProbe/1.0 (+https://probe.chaika.me/about)"

// page is what the templates can use. The limits come from the constants that enforce them.
type page struct {
	Title, Description, Name     string
	PublicURL, Version, Contact  string
	ContactURL                   string
	GraphQL, Off, Shared         bool
	Regions                      []struct{ Code, Name string }
	Methods, Records, Resolvers  []string
	UserAgent                    string
	RunsPerClient, RunsAtOnce    int
	TestsPerClient               int
	RunsPerTarget                int
	TestsPerSecond, SpreadSize   int
	MaxPackets, DefaultPackets   int
	ReuseSeconds, WorkerTimeoutS int
	Skill, SkillDescription      string
	SearchInstructions           string
}

// addPages serves the site: three pages and their style, script and pictures, all in the binary.
func (s *Service) addPages(e *echo.Echo, o Options) error {
	files, err := fs.Sub(webFiles, "web")
	if err != nil {
		return err
	}
	templates, err := template.New("").Funcs(template.FuncMap{"join": strings.Join}).ParseFS(files, "*.html")
	if err != nil {
		return err
	}
	assets := map[string]string{"style.css": "text/css; charset=utf-8", "app.js": "text/javascript; charset=utf-8", "statistics.js": "text/javascript; charset=utf-8", "favicon.svg": "image/svg+xml", "land.svg": "image/svg+xml"}
	bodies := map[string][]byte{}
	hash := sha256.New()
	for _, name := range []string{"app.js", "favicon.svg", "land.svg", "statistics.js", "style.css"} {
		body, err := fs.ReadFile(files, name)
		if err != nil {
			return err
		}
		hash.Write(body)
		bodies[name] = body
	}
	version := hex.EncodeToString(hash.Sum(nil))[:12]
	// The version is in the path because Cloudflare ignores the query when it caches for this zone.
	// A page from before a restart still gets its files, but nothing may keep them as that version.
	e.GET("/assets/:version/:name", func(c echo.Context) error {
		body, ok := bodies[c.Param("name")]
		if !ok {
			return echo.ErrNotFound
		}
		c.Response().Header().Set("Cache-Control", "no-store")
		if c.Param("version") == version {
			c.Response().Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		return c.Blob(http.StatusOK, assets[c.Param("name")], body)
	})

	contactURL := o.Contact
	if strings.Contains(o.Contact, "@") && !strings.Contains(o.Contact, "://") {
		contactURL = "mailto:" + o.Contact
	}
	base := page{
		PublicURL: s.publicURL, Version: version, Contact: strings.TrimPrefix(o.Contact, "https://"), ContactURL: contactURL,
		GraphQL: o.GraphQL, Off: o.Off, Regions: Regions, Methods: Methods, Records: Records, Resolvers: Resolvers, UserAgent: WorkerUserAgent,
		RunsPerClient: runsPerClient, RunsAtOnce: runsAtOnce, TestsPerClient: testsPerClient, RunsPerTarget: runsPerTarget,
		TestsPerSecond: testsPerSecond, SpreadSize: spreadSize, MaxPackets: maxPackets, DefaultPackets: defaultPackets,
		ReuseSeconds: int(reuseFor / time.Second), WorkerTimeoutS: 10,
		Skill: skillName, SkillDescription: skillDescription, SearchInstructions: searchInstructions,
	}
	guide, err := s.addAgents(e, base)
	if err != nil {
		return err
	}
	add := func(route, file string, p page) error {
		var b bytes.Buffer
		if err := templates.ExecuteTemplate(&b, file, p); err != nil {
			return err
		}
		e.GET(route, func(c echo.Context) error {
			h := c.Response().Header()
			h.Set("Cache-Control", "no-cache")
			h.Set("Vary", "Accept")
			h.Set("Link", links)
			if p.Shared {
				h.Set("X-Robots-Tag", "noindex")
			}
			// These two are mostly script, so a program gets what they show. Cloudflare turns the
			// other pages into Markdown by itself.
			if p.Name == "home" && wantsMarkdown(c.Request()) {
				if !p.Shared {
					return writeMarkdown(c, guide)
				}
				run, err := s.Find(c.Param("id"))
				if err != nil {
					return err
				}
				return s.showMarkdown(c, run)
			}
			return c.HTMLBlob(http.StatusOK, b.Bytes())
		})
		return nil
	}
	home, shared, about, api := base, base, base, base
	home.Name, home.Title = "home", "Probe: check a site from around the world"
	home.Description = "Run an HTTP, DNS or ping check of any public site from Action Delay's locations around the world."
	shared.Name, shared.Shared, shared.Title, shared.Description = "home", true, "Probe result", "The result of a check run from Action Delay's locations."
	about.Name, about.Title, about.Description = "about", "About Probe", "What Probe does, its limits, what it logs, and how to have your site left out."
	api.Name, api.Title, api.Description = "api", "Probe API", "Run HTTP, DNS and ping checks from your own code."
	for _, p := range []struct {
		route, file string
		page        page
	}{{"/", "index.html", home}, {"/r/:id", "index.html", shared}, {"/about", "about.html", about}, {"/api", "api.html", api}} {
		if err := add(p.route, p.file, p.page); err != nil {
			return err
		}
	}
	return nil
}
