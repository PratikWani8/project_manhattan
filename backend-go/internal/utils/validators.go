package utils

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"threeshots-backend/internal/models"
)

var (
	HHMMRegex    = regexp.MustCompile(`^\d{2}:\d{2}$`)
	DateOnlyRe   = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	StepIDRegex  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)
	EmailRegex   = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
)

func Contains(slice []string, item string) bool {
	for _, s := range slice {
		if s == item {
			return true
		}
	}
	return false
}

func TimeToMinutes(hhmm string) int {
	parts := strings.Split(hhmm, ":")
	if len(parts) != 2 {
		return -1
	}
	h, err1 := strconv.Atoi(parts[0])
	m, err2 := strconv.Atoi(parts[1])
	if err1 != nil || err2 != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return -1
	}
	return h*60 + m
}

func IsEndAfterStart(startTime, endTime string) bool {
	s := TimeToMinutes(startTime)
	e := TimeToMinutes(endTime)
	return s >= 0 && e > s
}

func Round2(n float64) float64 {
	return math.Round(n*100) / 100
}

func ParseEventDate(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02T15:04:05",
		"2006-01-02",
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, raw); err == nil {
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("invalid date format: %q", raw)
}

// ValidateSchedule deterministically detects invalid time ranges, out-of-window main event
// activities, and same-date overlapping exclusive resource collisions.
func ValidateSchedule(activities []models.ScheduleActivity, eventStartTime, eventEndTime string) []models.ScheduleConflict {
	conflicts := make([]models.ScheduleConflict, 0)
	evStart := TimeToMinutes(eventStartTime)
	evEnd := TimeToMinutes(eventEndTime)

	for _, act := range activities {
		s := TimeToMinutes(act.StartTime)
		e := TimeToMinutes(act.EndTime)
		if s < 0 || e < 0 || e <= s {
			conflicts = append(conflicts, models.ScheduleConflict{
				ActivityAID:    act.ID,
				ActivityATitle: act.Title,
				Reason:         fmt.Sprintf("Invalid time range (%s - %s) for %q.", act.StartTime, act.EndTime, act.Title),
				Severity:       "critical",
			})
		} else if !act.IsPreparation && evStart >= 0 && evEnd > evStart && (s < evStart || e > evEnd) {
			conflicts = append(conflicts, models.ScheduleConflict{
				ActivityAID:    act.ID,
				ActivityATitle: act.Title,
				Reason:         fmt.Sprintf("Main event activity %q (%s-%s) falls outside event window (%s-%s).", act.Title, act.StartTime, act.EndTime, eventStartTime, eventEndTime),
				Severity:       "high",
			})
		}
	}

	for i := 0; i < len(activities); i++ {
		for j := i + 1; j < len(activities); j++ {
			a := activities[i]
			b := activities[j]
			if a.Date != b.Date {
				continue
			}
			sA, eA := TimeToMinutes(a.StartTime), TimeToMinutes(a.EndTime)
			sB, eB := TimeToMinutes(b.StartTime), TimeToMinutes(b.EndTime)
			if sA < 0 || eA <= sA || sB < 0 || eB <= sB {
				continue
			}
			if !(sA < eB && sB < eA) {
				continue
			}
			setB := make(map[string]bool)
			for _, r := range b.ExclusiveResources {
				tr := strings.ToLower(strings.TrimSpace(r))
				if tr != "" {
					setB[tr] = true
				}
			}
			var shared []string
			seen := make(map[string]bool)
			for _, r := range a.ExclusiveResources {
				tr := strings.ToLower(strings.TrimSpace(r))
				if tr != "" && setB[tr] && !seen[tr] {
					shared = append(shared, tr)
					seen[tr] = true
				}
			}
			if len(shared) > 0 {
				joined := strings.Join(shared, ", ")
				conflicts = append(conflicts, models.ScheduleConflict{
					ActivityAID:    a.ID,
					ActivityBID:    b.ID,
					ActivityATitle: a.Title,
					ActivityBTitle: b.Title,
					Resource:       joined,
					Reason:         fmt.Sprintf("Exclusive resource conflict on [%s] between %q (%s-%s) and %q (%s-%s).", joined, a.Title, a.StartTime, a.EndTime, b.Title, b.StartTime, b.EndTime),
					Severity:       "critical",
				})
			}
		}
	}

	return conflicts
}

// BuildBudgetOptimizationProposal matches the legacy deterministic rebalancing algorithm.
func BuildBudgetOptimizationProposal(categories []models.BudgetCategoryItem, totalBudget float64) *models.PendingOptimization {
	var currentAllocated float64
	for _, c := range categories {
		currentAllocated += c.Allocated
	}
	overspendAmount := Round2(currentAllocated - totalBudget)
	if overspendAmount <= 0 {
		return nil
	}

	sorted := make([]models.BudgetCategoryItem, len(categories))
	copy(sorted, categories)
	sort.SliceStable(sorted, func(i, j int) bool {
		return sorted[i].Allocated > sorted[j].Allocated
	})
	overspending := make([]string, 0, 2)
	for i := 0; i < len(sorted) && i < 2; i++ {
		overspending = append(overspending, sorted[i].Category)
	}

	var flexiblePool []models.BudgetCategoryItem
	var totalFlexible float64
	for _, c := range categories {
		if c.Flexible && c.Allocated > 0 {
			flexiblePool = append(flexiblePool, c)
			totalFlexible += c.Allocated
		}
	}

	if totalFlexible < overspendAmount {
		var adjustable []models.BudgetCategoryItem
		var totalAdjustable float64
		for _, c := range categories {
			if c.Category != "Emergency reserve" && c.Allocated > 0 {
				adjustable = append(adjustable, c)
				totalAdjustable += c.Allocated
			}
		}
		ratio := 1.0
		if totalAdjustable > 0 {
			ratio = math.Max(0, (totalAdjustable-overspendAmount)/totalAdjustable)
		}
		pct := int(math.Round((1 - ratio) * 100))
		props := make([]models.ProposedAllocation, 0, len(adjustable))
		for _, c := range adjustable {
			props = append(props, models.ProposedAllocation{
				Category:          c.Category,
				CurrentAllocated:  c.Allocated,
				ProposedAllocated: math.Floor(c.Allocated * ratio),
				Rationale:         fmt.Sprintf("Proportional %d%% reduction to eliminate %.2f total overspend.", pct, overspendAmount),
			})
		}
		return &models.PendingOptimization{
			OverspendingCategories: overspending,
			OverspendAmount:        overspendAmount,
			ProposedAllocations:    props,
			Summary:                fmt.Sprintf("Reduced discretionary and operational categories proportionally to bring total allocation under %.2f.", totalBudget),
			CreatedAt:              time.Now().UTC(),
		}
	}

	ratio := (totalFlexible - overspendAmount) / totalFlexible
	pct := int(math.Round((1 - ratio) * 100))
	props := make([]models.ProposedAllocation, 0, len(flexiblePool))
	for _, c := range flexiblePool {
		props = append(props, models.ProposedAllocation{
			Category:          c.Category,
			CurrentAllocated:  c.Allocated,
			ProposedAllocated: math.Floor(c.Allocated * ratio),
			Rationale:         fmt.Sprintf("Flexible category scaled by %d%% to preserve core venue and emergency reserve.", pct),
		})
	}
	return &models.PendingOptimization{
		OverspendingCategories: overspending,
		OverspendAmount:        overspendAmount,
		ProposedAllocations:    props,
		Summary:                fmt.Sprintf("Rebalanced flexible categories by %d%% to resolve %.2f overspend without reducing Emergency reserve.", pct, overspendAmount),
		CreatedAt:              time.Now().UTC(),
	}
}
