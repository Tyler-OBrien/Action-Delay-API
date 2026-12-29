package config

import (
	"strings"
	"testing"
)

// A table may back several families only when the extras are GraphQL-only;
// otherwise the rewriter's table index would silently keep the last one.
func TestGraphQLOnlySharesTablesOthersDoNot(t *testing.T) {
	c, err := Load("../../config.yaml")
	if err != nil {
		t.Fatalf("shipped config must load: %v", err)
	}
	for i := range c.Families {
		if c.Families[i].Name == "workersDelayRuns" {
			c.Families[i].GraphQLOnly = false
		}
	}
	err = c.validate()
	if err == nil || !strings.Contains(err.Error(), "claimed by both") {
		t.Fatalf("a routed family sharing job_runs must be rejected, got %v", err)
	}
}
