package services

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type WeatherForecastResult struct {
	Available                bool     `json:"available"`
	Provider                 string   `json:"provider"`
	RetrievedAt              string   `json:"retrievedAt"`
	LocationResolved         string   `json:"locationResolved,omitempty"`
	EventDate                string   `json:"eventDate"`
	IsHistoricalBaseline     bool     `json:"isHistoricalBaseline,omitempty"`
	BaselineDate             string   `json:"baselineDate,omitempty"`
	Summary                  string   `json:"summary,omitempty"`
	TemperatureMaxC          *float64 `json:"temperatureMaxC,omitempty"`
	TemperatureMinC          *float64 `json:"temperatureMinC,omitempty"`
	PrecipitationProbability *float64 `json:"precipitationProbability,omitempty"`
	PrecipitationMm          *float64 `json:"precipitationMm,omitempty"`
	WindSpeedMaxKmh          *float64 `json:"windSpeedMaxKmh,omitempty"`
	WeatherCode              *int     `json:"weatherCode,omitempty"`
	Risks                    []string `json:"risks"`
	Recommendations          []string `json:"recommendations"`
	UnavailableReason        string   `json:"unavailableReason,omitempty"`
}

var datePattern = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})$`)

func getPreviousYearDate(dateOnly string) string {
	m := datePattern.FindStringSubmatch(dateOnly)
	if len(m) != 4 {
		return ""
	}
	y, err := strconv.Atoi(m[1])
	if err != nil {
		return ""
	}
	month := m[2]
	day := m[3]
	if month == "02" && day == "29" {
		day = "28"
	}
	return fmt.Sprintf("%04d-%s-%s", y-1, month, day)
}

func interpretWeatherCode(code int) string {
	switch {
	case code == 0:
		return "Clear sky"
	case code <= 3:
		return "Partly cloudy"
	case code <= 48:
		return "Fog or low visibility"
	case code <= 67:
		return "Rain / Drizzle"
	case code <= 77:
		return "Snowfall"
	case code <= 82:
		return "Rain showers"
	case code >= 95:
		return "Thunderstorm"
	default:
		return "Variable conditions"
	}
}

func GetWeatherForecast(ctx context.Context, client *http.Client, location, eventDateISO string) WeatherForecastResult {
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	retrievedAt := time.Now().UTC().Format(time.RFC3339)
	dateOnly := strings.Split(eventDateISO, "T")[0]

	base := WeatherForecastResult{
		Available:       false,
		Provider:        "Open-Meteo",
		RetrievedAt:     retrievedAt,
		EventDate:       dateOnly,
		Risks:           []string{},
		Recommendations: []string{},
	}

	geoURL := fmt.Sprintf("https://geocoding-api.open-meteo.com/v1/search?name=%s&count=1&language=en&format=json", url.QueryEscape(location))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, geoURL, nil)
	if err != nil {
		base.UnavailableReason = err.Error()
		return base
	}
	geoRes, err := client.Do(req)
	if err != nil {
		base.UnavailableReason = err.Error()
		return base
	}
	defer geoRes.Body.Close()

	if geoRes.StatusCode < 200 || geoRes.StatusCode >= 300 {
		base.UnavailableReason = fmt.Sprintf("Geocoding provider returned HTTP %d.", geoRes.StatusCode)
		return base
	}

	var geoData struct {
		Results []struct {
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
			Name      string  `json:"name"`
			Country   string  `json:"country"`
		} `json:"results"`
	}
	if err := json.NewDecoder(geoRes.Body).Decode(&geoData); err != nil || len(geoData.Results) == 0 {
		base.UnavailableReason = fmt.Sprintf("Could not geocode location %q. Try specifying a city name.", location)
		return base
	}
	place := geoData.Results[0]
	resolved := place.Name
	if place.Country != "" {
		resolved = fmt.Sprintf("%s, %s", place.Name, place.Country)
	}
	base.LocationResolved = resolved

	forecastURL := fmt.Sprintf(
		"https://api.open-meteo.com/v1/forecast?latitude=%f&longitude=%f&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,windspeed_10m_max&timezone=auto&start_date=%s&end_date=%s",
		place.Latitude, place.Longitude, dateOnly, dateOnly,
	)
	wxReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, forecastURL, nil)
	wxRes, err := client.Do(wxReq)
	if err != nil {
		base.UnavailableReason = err.Error()
		return base
	}
	defer wxRes.Body.Close()

	if wxRes.StatusCode == http.StatusBadRequest {
		baseline := getPreviousYearDate(dateOnly)
		if baseline != "" {
			archURL := fmt.Sprintf(
				"https://archive-api.open-meteo.com/v1/archive?latitude=%f&longitude=%f&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max&timezone=auto&start_date=%s&end_date=%s",
				place.Latitude, place.Longitude, baseline, baseline,
			)
			archReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, archURL, nil)
			if archRes, err := client.Do(archReq); err == nil {
				defer archRes.Body.Close()
				if archRes.StatusCode >= 200 && archRes.StatusCode < 300 {
					var arch struct {
						Daily struct {
							WeatherCode []int     `json:"weathercode"`
							TMax        []float64 `json:"temperature_2m_max"`
							TMin        []float64 `json:"temperature_2m_min"`
							PrecipSum   []float64 `json:"precipitation_sum"`
							WindMax     []float64 `json:"windspeed_10m_max"`
						} `json:"daily"`
					}
					if err := json.NewDecoder(archRes.Body).Decode(&arch); err == nil && len(arch.Daily.WeatherCode) > 0 {
						code := arch.Daily.WeatherCode[0]
						tMax := firstFloat(arch.Daily.TMax)
						tMin := firstFloat(arch.Daily.TMin)
						rain := firstFloat(arch.Daily.PrecipSum)
						wind := firstFloat(arch.Daily.WindMax)
						risks := []string{}
						recs := []string{}
						if rain >= 2 {
							risks = append(risks, fmt.Sprintf("Historical rainfall on %s (%.1fmm recorded).", baseline, rain))
							recs = append(recs, "Reserve waterproof canopies/tents or confirm an indoor backup hall 72 hours prior.")
						}
						if wind >= 30 {
							risks = append(risks, fmt.Sprintf("Historical wind gusts up to %.1f km/h on %s.", wind, baseline))
							recs = append(recs, "Plan weighted ballasts for temporary trusses, banners, and stage backdrops.")
						}
						if tMax >= 35 {
							risks = append(risks, fmt.Sprintf("High historical temperature (%.1f°C max on %s).", tMax, baseline))
							recs = append(recs, "Plan shaded hydration stations for guests and crew.")
						}
						if len(recs) == 0 {
							recs = append(recs, "Historical conditions appear mild; re-check the live 16-day forecast 72 hours before the event.")
						}
						return WeatherForecastResult{
							Available:            true,
							Provider:             "Open-Meteo Archive",
							RetrievedAt:          retrievedAt,
							LocationResolved:     resolved,
							EventDate:            dateOnly,
							IsHistoricalBaseline: true,
							BaselineDate:         baseline,
							Summary:              interpretWeatherCode(code),
							TemperatureMaxC:      &tMax,
							TemperatureMinC:      &tMin,
							PrecipitationMm:      &rain,
							WindSpeedMaxKmh:      &wind,
							WeatherCode:          &code,
							Risks:                risks,
							Recommendations:      recs,
						}
					}
				}
			}
		}
		base.UnavailableReason = fmt.Sprintf("Forecast horizon unavailable for %s (Open-Meteo supports up to 16 days ahead).", dateOnly)
		return base
	}

	if wxRes.StatusCode < 200 || wxRes.StatusCode >= 300 {
		base.UnavailableReason = fmt.Sprintf("Weather forecast API returned HTTP %d.", wxRes.StatusCode)
		return base
	}

	var wx struct {
		Daily struct {
			WeatherCode []int     `json:"weathercode"`
			TMax        []float64 `json:"temperature_2m_max"`
			TMin        []float64 `json:"temperature_2m_min"`
			PrecipSum   []float64 `json:"precipitation_sum"`
			PrecipProb  []float64 `json:"precipitation_probability_max"`
			WindMax     []float64 `json:"windspeed_10m_max"`
		} `json:"daily"`
	}
	if err := json.NewDecoder(wxRes.Body).Decode(&wx); err != nil || len(wx.Daily.WeatherCode) == 0 {
		base.UnavailableReason = "No forecast data returned for the selected event date."
		return base
	}

	code := wx.Daily.WeatherCode[0]
	tMax := firstFloat(wx.Daily.TMax)
	tMin := firstFloat(wx.Daily.TMin)
	rainProb := firstFloat(wx.Daily.PrecipProb)
	rainMm := firstFloat(wx.Daily.PrecipSum)
	wind := firstFloat(wx.Daily.WindMax)

	risks := []string{}
	recs := []string{}
	if rainProb >= 40 || rainMm >= 2 {
		risks = append(risks, fmt.Sprintf("Elevated precipitation risk (%.0f%% chance, %.1fmm expected).", rainProb, rainMm))
		recs = append(recs,
			"Reserve waterproof canopies/tents or confirm an indoor backup hall 48 hours prior.",
			"Protect outdoor audio, lighting, and electrical distribution with IP-rated covers.",
		)
	}
	if wind >= 30 {
		risks = append(risks, fmt.Sprintf("High wind gusts forecasted up to %.1f km/h.", wind))
		recs = append(recs, "Use weighted ballasts on temporary trusses, banners, and stage backdrops.")
	}
	if tMax >= 35 {
		risks = append(risks, fmt.Sprintf("High ambient temperature (%.1f°C max).", tMax))
		recs = append(recs, "Add shaded hydration stations and misting fans for guests and crew.")
	}
	if len(risks) == 0 {
		recs = append(recs, "Weather conditions appear favorable; maintain standard contingency canopy standby.")
	}

	return WeatherForecastResult{
		Available:                true,
		Provider:                 "Open-Meteo",
		RetrievedAt:              retrievedAt,
		LocationResolved:         resolved,
		EventDate:                dateOnly,
		Summary:                  interpretWeatherCode(code),
		TemperatureMaxC:          &tMax,
		TemperatureMinC:          &tMin,
		PrecipitationProbability: &rainProb,
		PrecipitationMm:          &rainMm,
		WindSpeedMaxKmh:          &wind,
		WeatherCode:              &code,
		Risks:                    risks,
		Recommendations:          recs,
	}
}

func firstFloat(s []float64) float64 {
	if len(s) == 0 {
		return 0
	}
	return s[0]
}
