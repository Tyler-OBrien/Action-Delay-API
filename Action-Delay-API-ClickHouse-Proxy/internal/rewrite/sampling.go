package rewrite

import "adp-proxy/internal/config"

// TierChoice is the result of adaptive-sampling tier selection.
type TierChoice struct {
	TierID      string // "raw" or a tier key (e.g. "m30", "h12")
	IntervalMin int    // bucket interval in minutes
}

// PickDataSet walks the configured ladder and returns the first interval whose estimated point count
// (spanMinutes / interval) fits within maxPoints. Falls back to the coarsest
// rung when nothing fits.
func PickDataSet(ladder []config.LadderEntry, spanMinutes float64, maxPoints int) TierChoice {
	chosen := ladder[len(ladder)-1]
	for _, e := range ladder {
		est := spanMinutes / float64(e.Minutes)
		if est <= float64(maxPoints) {
			chosen = e
			break
		}
	}
	return TierChoice{TierID: chosen.Tier, IntervalMin: chosen.Minutes}
}

// RawOnlyChoice picks the bucket interval for a tier-less (MV-less) family. The
// interval is computed directly from the span rather than snapped to the ladder,
// so it stays bounded (≈ maxPoints rows) at any range, including 100-year spans.
func RawOnlyChoice(spanMin, maxPoints int) TierChoice {
	if maxPoints < 1 {
		maxPoints = 1
	}
	iv := (spanMin + maxPoints - 1) / maxPoints // ceil
	if iv < 1 {
		iv = 1
	}
	return TierChoice{TierID: "raw", IntervalMin: iv}
}

// ResolveTier maps a TierChoice onto a family's physical table, time column and
// native granularity (raw = 1 minute). The chosen interval is clamped so it can
// never be finer than the tier's own bucket size.
func ResolveTier(fam *config.Family, choice TierChoice) (table, timeCol string, intervalMin int) {
	gran := 1
	if !fam.Prepared(choice.TierID) {
		table, timeCol = fam.Raw.Table, fam.Raw.TimeCol
	} else {
		t := fam.Tiers[choice.TierID]
		table, timeCol, gran = t.Table, t.TimeCol, t.GranularityMin
	}
	intervalMin = choice.IntervalMin
	if intervalMin < gran {
		intervalMin = gran
	}
	return table, timeCol, intervalMin
}
