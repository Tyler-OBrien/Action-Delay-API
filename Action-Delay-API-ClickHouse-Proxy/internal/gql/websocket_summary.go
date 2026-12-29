package gql

import (
	"fmt"
	"strings"

	"github.com/graphql-go/graphql"
)

// A window summary deliberately has no time bucket. Lifetime reports arrive
// when connections end; this describes reported sessions, not ongoing ones.
func websocketSummaryField(plan *familyPlan, res *Resolver) *graphql.Field {
	point := graphql.NewObject(graphql.ObjectConfig{Name: "WebsocketMonitoringSummaryPoint", Fields: graphql.Fields{
		"source":              &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
		"medianDuration":      &graphql.Field{Type: graphql.Float},
		"p10Duration":         &graphql.Field{Type: graphql.Float},
		"p90Duration":         &graphql.Field{Type: graphql.Float},
		"atLeast1HourCount":   &graphql.Field{Type: graphql.Float},
		"atLeast6HoursCount":  &graphql.Field{Type: graphql.Float},
		"atLeast24HoursCount": &graphql.Field{Type: graphql.Float},

		"count":          &graphql.Field{Type: graphql.NewNonNull(graphql.Float)},
		"lastReportedAt": &graphql.Field{Type: timeScalar},
	}})
	return &graphql.Field{
		Type: graphql.NewList(graphql.NewNonNull(point)),
		Args: graphql.FieldConfigArgument{
			"from":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(timeScalar)},
			"to":        &graphql.ArgumentConfig{Type: graphql.NewNonNull(timeScalar)},
			"source":    &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"closecode": &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			from, to, err := timeRange(p, res.cfg)
			if err != nil {
				return nil, err
			}
			filters := map[string][]string{}
			for _, name := range []string{"source", "closecode"} {
				if values, given := stringsArg(p, name); given {
					if len(values) == 0 {
						return []map[string]any{}, nil
					}
					filters[name] = values
				}
			}
			rows, err := res.run(p.Context, Question{SQL: websocketSummarySQL(plan, filters, from.Unix(), to.Unix()),
				Field: p.Info.FieldName, Table: plan.fam.Raw.Table, Tier: "raw", SpanMin: int(to.Sub(from).Minutes())})
			if err != nil {
				return nil, err
			}
			for _, row := range rows {
				if row["lastReportedAt"] != nil {
					t, err := parseCHTime(row["lastReportedAt"])
					if err != nil {
						return nil, err
					}
					row["lastReportedAt"] = t
				}
			}
			if rows == nil {
				rows = []map[string]any{}
			}
			return rows, nil
		},
	}
}

func websocketSummarySQL(plan *familyPlan, filters map[string][]string, from, to int64) string {
	timeCol := quoteIdent(plan.fam.Raw.TimeCol)
	source := quoteIdent(plan.dimField["source"])
	duration := quoteIdent(plan.fam.Metrics["duration"].Raw)
	where := []string{fmt.Sprintf("%s >= toDateTime(%d)", timeCol, from), fmt.Sprintf("%s <= toDateTime(%d)", timeCol, to)}
	if plan.fam.Raw.Filter != "" {
		where = append(where, plan.fam.Raw.Filter)
	}
	for _, name := range sortedKeys(filters) {
		values := filters[name]
		if len(values) == 0 {
			where = append(where, "1 = 0")
			continue
		}
		quoted := make([]string, len(values))
		for i, value := range values {
			quoted[i] = quoteString(value)
		}
		where = append(where, fmt.Sprintf("%s IN (%s)", quoteIdent(plan.dimField[name]), strings.Join(quoted, ", ")))
	}
	return fmt.Sprintf("SELECT %s AS source, medianExact(%s) AS medianDuration, quantileExact(0.1)(%[2]s) AS p10Duration, quantileExact(0.9)(%[2]s) AS p90Duration, countIf(%[2]s >= 3600000) AS atLeast1HourCount, countIf(%[2]s >= 21600000) AS atLeast6HoursCount, countIf(%[2]s >= 86400000) AS atLeast24HoursCount, count() AS count, max(%[3]s) AS lastReportedAt FROM %s WHERE %s GROUP BY %s ORDER BY %s", source, duration, timeCol, quoteIdent(plan.fam.Raw.Table), strings.Join(where, " AND "), source, source)
}
