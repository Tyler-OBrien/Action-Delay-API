// Package names knows which jobs, job types, locations and regions exist. It finds them by the
// names people write in an address: any case, and a job by its internal or its public name.
package names

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"sync/atomic"
	"time"

	"action-delay-api/internal/db"
)

const (
	refreshEvery = 30 * time.Second
	retryEvery   = 5 * time.Second // until the names were read once
)

// Job is a job's stored names.
type Job struct {
	Name string // the internal name, which every table uses
	Type string
}

// Cache holds the names in memory. Run keeps them fresh.
type Cache struct {
	db      *db.Queries
	current atomic.Pointer[snapshot]
}

// snapshot is every name at one moment. Its keys are lower case.
type snapshot struct {
	jobs      map[string]Job
	types     map[string]string
	byType    map[string][]string
	locations map[string]string
	allPlaces []string
	regions   map[string][]string
}

// New returns a Cache that is empty until Refresh or Run.
func New(queries *db.Queries) *Cache {
	c := &Cache{db: queries}
	c.current.Store(&snapshot{})
	return c
}

// Run reads the names again every 30 seconds until ctx ends. When that fails the last ones stay.
func (c *Cache) Run(ctx context.Context) {
	for {
		wait := refreshEvery
		if len(c.current.Load().jobs) == 0 {
			wait = retryEvery
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		if err := c.Refresh(ctx); err != nil && ctx.Err() == nil {
			slog.Error("Could not read the job and location names", "error", err)
		}
	}
}

// Refresh reads the names now.
func (c *Cache) Refresh(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	jobs, err := c.db.JobNames(ctx)
	if err != nil {
		return fmt.Errorf("jobs: %w", err)
	}
	locations, err := c.db.LocationNames(ctx)
	if err != nil {
		return fmt.Errorf("locations: %w", err)
	}
	c.current.Store(newSnapshot(jobs, locations))
	return nil
}

func newSnapshot(jobs []db.JobNamesRow, locations []db.LocationNamesRow) *snapshot {
	s := &snapshot{
		jobs:      map[string]Job{},
		types:     map[string]string{},
		byType:    map[string][]string{},
		locations: map[string]string{},
		regions:   map[string][]string{},
	}
	for _, row := range jobs {
		// An internal name wins over a public name that is spelled the same.
		s.jobs[strings.ToLower(row.InternalJobName)] = Job{Name: row.InternalJobName, Type: row.JobType}
		jobType := strings.ToLower(row.JobType)
		s.types[jobType] = row.JobType
		s.byType[jobType] = append(s.byType[jobType], row.InternalJobName)
	}
	for _, row := range jobs {
		if public := strings.ToLower(row.JobName); s.jobs[public] == (Job{}) {
			s.jobs[public] = Job{Name: row.InternalJobName, Type: row.JobType}
		}
	}
	for _, row := range locations {
		s.locations[strings.ToLower(row.LocationName)] = row.LocationName
		s.allPlaces = append(s.allPlaces, row.LocationName)
		region := strings.ToLower(row.FriendlyRegionName)
		s.regions[region] = append(s.regions[region], row.LocationName)
	}
	return s
}

// Job finds a job by its internal or public name. The slashes in the name of an AI model may be
// written as %2F.
func (c *Cache) Job(name string) (Job, bool) {
	job, ok := c.current.Load().jobs[strings.ReplaceAll(strings.ToLower(name), "%2f", "/")]
	return job, ok
}

// Type returns a job type as it is stored ("Perf" for "perf").
func (c *Cache) Type(name string) (string, bool) {
	stored, ok := c.current.Load().types[strings.ToLower(name)]
	return stored, ok
}

// JobsOfType returns the internal names of a type's jobs. Don't change the slice.
func (c *Cache) JobsOfType(name string) []string {
	return c.current.Load().byType[strings.ToLower(name)]
}

// Location returns a location's name as it is stored.
func (c *Cache) Location(name string) (string, bool) {
	stored, ok := c.current.Load().locations[strings.ToLower(name)]
	return stored, ok
}

// Locations returns every location. Don't change the slice.
func (c *Cache) Locations() []string { return c.current.Load().allPlaces }

// Region returns the locations of a region ("EU"). Don't change the slice.
func (c *Cache) Region(name string) []string {
	return c.current.Load().regions[strings.ToLower(name)]
}

// Fixed returns a Cache with these names, for tests.
func Fixed(jobs []db.JobNamesRow, locations []db.LocationNamesRow) *Cache {
	c := &Cache{}
	c.current.Store(newSnapshot(jobs, locations))
	return c
}
