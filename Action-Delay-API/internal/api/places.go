package api

import (
	"strings"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/db"
	"action-delay-api/internal/roster"
)

// location is one of the servers that watch for changes, and the data center it reaches.
type location struct {
	LocationName             string           `json:"locationName"`
	FriendlyLocationName     string           `json:"friendlyLocationName"`
	FriendlyRegionName       string           `json:"friendlyRegionName"`
	Region                   string           `json:"region"`
	Provider                 string           `json:"provider"`
	ASN                      int32            `json:"asn"`
	CfLatency                float64          `json:"cfLatency"`
	PathToCF                 string           `json:"pathToCf"`
	LocationLatitude         float64          `json:"locationLatitude"`
	LocationLongitude        float64          `json:"locationLongitude"`
	ColoFriendlyLocationName string           `json:"coloFriendlyLocationName"`
	ColoID                   int32            `json:"coloId"`
	IATA                     string           `json:"iata"`
	LastUpdate               time.Time        `json:"lastUpdate"`
	LastChange               time.Time        `json:"lastChange"`
	Enabled                  bool             `json:"enabled"`
	ColoLatitude             float64          `json:"coloLatitude"`
	ColoLongitude            float64          `json:"coloLongitude"`
	Roster                   *roster.Location `json:"roster,omitempty"`
}

func (s *Server) newLocation(row db.Location) location {
	return location{
		LocationName:             row.LocationName,
		FriendlyLocationName:     row.FriendlyLocationName,
		FriendlyRegionName:       row.FriendlyRegionName,
		Region:                   row.Region,
		Provider:                 row.Provider,
		ASN:                      row.ASN,
		CfLatency:                row.CfLatency,
		PathToCF:                 row.PathToCF,
		LocationLatitude:         row.LocationLatitude,
		LocationLongitude:        row.LocationLongitude,
		ColoFriendlyLocationName: row.ColoFriendlyLocationName,
		ColoID:                   row.ColoID,
		IATA:                     row.IATA,
		LastUpdate:               row.LastUpdate.UTC(),
		LastChange:               row.LastChange.UTC(),
		Enabled:                  row.Enabled,
		ColoLatitude:             row.ColoLatitude,
		ColoLongitude:            row.ColoLongitude,
		Roster:                   s.Roster.Get(row.LocationName),
	}
}

func (s *Server) locations(c *echo.Context) error {
	rows, err := s.DB.Locations(c.Request().Context())
	if err != nil {
		return err
	}
	return data(c, convert(rows, s.newLocation))
}

func (s *Server) location(c *echo.Context) error {
	name, ok := s.Names.Location(c.Param("location"))
	if !ok {
		return errLocation
	}
	row, err := s.DB.Location(c.Request().Context(), name)
	if db.NotFound(err) {
		return errLocation
	}
	if err != nil {
		return err
	}
	return data(c, s.newLocation(row))
}

// colo is a Cloudflare data center.
type colo struct {
	ID         int32   `json:"ID"`
	IATA       string  `json:"IATA"`
	CfRegionLB *string `json:"cfRegionLB,omitempty"`
	NiceName   string  `json:"niceName"`
	Country    string  `json:"country"`
	Latitude   float64 `json:"lat"`
	Longitude  float64 `json:"long"`
	CfRegionDO *string `json:"cfRegionDO,omitempty"`
}

func (s *Server) colos(c *echo.Context) error {
	rows, err := s.DB.Colos(c.Request().Context())
	if err != nil {
		return err
	}
	return data(c, convert(rows, func(row db.Colo) colo {
		return colo{row.ColoID, row.IATA, row.CfRegionLb, row.FriendlyName, row.Country, row.Latitude, row.Longitude, row.CfRegionDo}
	}))
}

func (s *Server) coloNames(c *echo.Context) error {
	rows, err := s.DB.Colos(c.Request().Context())
	if err != nil {
		return err
	}
	type name struct {
		ID   int32  `json:"ID"`
		IATA string `json:"IATA"`
	}
	return data(c, convert(rows, func(row db.Colo) name { return name{row.ColoID, row.IATA} }))
}

func (s *Server) coloRegionsByName(c *echo.Context) error {
	return coloRegions(s, c, func(row db.Colo) string { return row.IATA })
}

func (s *Server) coloRegionsByID(c *echo.Context) error {
	return coloRegions(s, c, func(row db.Colo) int32 { return row.ColoID })
}

// coloRegions answers with the Durable Objects region of each data center that has one. Some
// names are used by several data centers: the one with the lowest ID counts.
func coloRegions[Key comparable](s *Server, c *echo.Context, key func(db.Colo) Key) error {
	rows, err := s.DB.Colos(c.Request().Context())
	if err != nil {
		return err
	}
	regions := map[Key]string{}
	for _, row := range rows {
		if _, taken := regions[key(row)]; !taken && row.CfRegionDo != nil && strings.TrimSpace(*row.CfRegionDo) != "" {
			regions[key(row)] = *row.CfRegionDo
		}
	}
	return data(c, regions)
}

type incident struct {
	ID             string     `json:"id"`
	RuleID         string     `json:"ruleId"`
	InternalRuleID string     `json:"internalRuleId"`
	Target         string     `json:"target"`
	TargetType     int32      `json:"targetType"`
	StartedAt      time.Time  `json:"startedAt"`
	EndedAt        *time.Time `json:"endedAt,omitempty"`
	Active         bool       `json:"active"`
	CurrentValue   string     `json:"currentValue"`
	ThresholdValue string     `json:"thresholdValue"`
}

// incidents answers with what is going on now for a job type.
func (s *Server) incidents(c *echo.Context) error {
	jobType := c.Param("type")
	if known, ok := s.Names.Type(jobType); ok {
		jobType = known
	}
	rows, err := s.DB.ActiveIncidents(c.Request().Context(), jobType)
	if err != nil {
		return err
	}
	return data(c, convert(rows, func(row db.Incident) incident {
		return incident{row.ID, row.RuleID, row.InternalRuleID, row.Target, row.TargetType,
			row.StartedAt.UTC(), utc(row.EndedAt), row.Active, row.CurrentValue, row.ThresholdValue}
	}))
}
