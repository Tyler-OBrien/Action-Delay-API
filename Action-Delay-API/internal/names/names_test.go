package names

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"action-delay-api/internal/db"
)

func TestLookups(t *testing.T) {
	c := Fixed([]db.JobNamesRow{
		{InternalJobName: "worker", JobName: "Worker Script Delay Job", JobType: "CloudflareDelay"},
		{InternalJobName: "dns", JobName: "worker", JobType: "CloudflareDelay"},
		{InternalJobName: "@cf/meta/llama-3.1-8b", JobName: "Llama", JobType: "AI"},
	}, []db.LocationNamesRow{
		{LocationName: "AMS", FriendlyRegionName: "EU"},
		{LocationName: "FRA", FriendlyRegionName: "EU"},
		{LocationName: "SIN", FriendlyRegionName: "AS"},
	})

	for name, want := range map[string]string{
		"worker":                      "worker", // not dns, whose public name is the same
		"WORKER":                      "worker",
		"worker script delay job":     "worker",
		"@cf/meta/llama-3.1-8b":       "@cf/meta/llama-3.1-8b",
		"@cf%2Fmeta%2Fllama-3.1-8b":   "@cf/meta/llama-3.1-8b",
		"@cf%2fmeta%2fLlama-3.1-8b":   "@cf/meta/llama-3.1-8b",
		"@cf/meta/llama-3.1-8b/other": "",
		"":                            "",
	} {
		job, ok := c.Job(name)
		assert.Equal(t, want, job.Name, name)
		assert.Equal(t, want != "", ok, name)
	}

	stored, ok := c.Type("cloudflaredelay")
	assert.True(t, ok)
	assert.Equal(t, "CloudflareDelay", stored)
	assert.Equal(t, []string{"worker", "dns"}, c.JobsOfType("cloudflaredelay"))
	assert.Empty(t, c.JobsOfType("nope"))

	location, ok := c.Location("ams")
	assert.True(t, ok)
	assert.Equal(t, "AMS", location)
	assert.Equal(t, []string{"AMS", "FRA"}, c.Region("eu"))
	assert.Equal(t, []string{"AMS", "FRA", "SIN"}, c.Locations())

	_, ok = New(nil).Job("worker") // before the first refresh
	assert.False(t, ok)
}
