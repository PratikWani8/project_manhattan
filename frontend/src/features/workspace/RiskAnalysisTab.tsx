import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CloudRain, ShieldAlert, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem, RiskItem } from '../../types';
import { StatusBadge, getVerificationTone } from '../../components/ui/StatusBadge';
import { formatDateTimeShort } from '../../utils/format';

interface WeatherResponse {
  isOutdoor: boolean;
  forecast: {
    available: boolean;
    provider: string;
    retrievedAt: string;
    locationResolved?: string;
    eventDate: string;
    isHistoricalBaseline?: boolean;
    baselineDate?: string;
    summary?: string;
    temperatureMaxC?: number;
    temperatureMinC?: number;
    precipitationProbability?: number;
    precipitationMm?: number;
    windSpeedMaxKmh?: number;
    risks: string[];
    recommendations: string[];
    unavailableReason?: string;
  };
}

export function RiskAnalysisTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const [severityFilter, setSeverityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const risksQuery = useQuery({
    queryKey: ['event', event._id, 'risks', severityFilter, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (severityFilter) qs.set('severity', severityFilter);
      if (statusFilter) qs.set('status', statusFilter);
      return apiRequest<{ risks: RiskItem[] }>(`/api/events/${event._id}/risks?${qs.toString()}`);
    },
  });

  const weatherQuery = useQuery({
    queryKey: ['event', event._id, 'weather'],
    queryFn: () => apiRequest<WeatherResponse>(`/api/events/${event._id}/weather`),
  });

  const updateRiskMutation = useMutation({
    mutationFn: ({ riskId, status }: { riskId: string; status: RiskItem['status'] }) =>
      apiRequest(`/api/events/${event._id}/risks/${riskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['event', event._id, 'risks'] }),
  });

  const risks = risksQuery.data?.risks || [];
  const wx = weatherQuery.data?.forecast;

  return (
    <div className="space-y-5">
      {/* Weather Contingency Panel */}
      <div className="rounded-md border border-border bg-card p-4 text-xs shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudRain className="h-4 w-4 text-accent" />
            <h3 className="text-sm font-semibold">Weather Contingency Intelligence</h3>
            <StatusBadge
              label={event.isOutdoor ? 'Outdoor Event' : 'Indoor Event'}
              tone={event.isOutdoor ? 'warning' : 'neutral'}
            />
          </div>
          {wx && (
            <span className="font-mono text-[11px] text-mutedText">
              {wx.provider} · {formatDateTimeShort(wx.retrievedAt)}
            </span>
          )}
        </div>

        {weatherQuery.isLoading ? (
          <p className="mt-2 text-secondaryText">Querying real weather forecast provider...</p>
        ) : wx?.available ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <div className="rounded border border-border bg-surface p-3">
              <div className="text-mutedText">Location &amp; Conditions</div>
              <div className="mt-1 font-medium text-primaryText">
                {wx.locationResolved} — {wx.summary}
              </div>
            </div>
            <div className="rounded border border-border bg-surface p-3">
              <div className="text-mutedText">Temperature Range</div>
              <div className="mt-1 font-mono text-primaryText">
                {wx.temperatureMinC}°C – {wx.temperatureMaxC}°C
              </div>
            </div>
            <div className="rounded border border-border bg-surface p-3">
              <div className="text-mutedText">Rain / Wind</div>
              <div className="mt-1 font-mono text-primaryText">
                {wx.precipitationProbability !== undefined
                  ? `${wx.precipitationProbability}% rain`
                  : `${wx.precipitationMm ?? 0} mm rain`}{' '}
                · {wx.windSpeedMaxKmh} km/h
              </div>
            </div>
            <div className="rounded border border-border bg-surface p-3">
              <div className="text-mutedText">Contingency Guidance</div>
              <div className="mt-1 text-secondaryText">
                {wx.recommendations[0] || 'Standard standby.'}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-2 rounded border border-border bg-inputBg p-3 text-secondaryText">
            Weather forecast unavailable:{' '}
            {wx?.unavailableReason || 'Provider could not return forecast data.'}
            {event.isOutdoor && (
              <div className="mt-1 text-warning">
                Outdoor fallback recommendation: Confirm indoor backup hall or tented cover 72 hours
                before event.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Risk Matrix + Filters */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-card p-4 shadow-card">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-secondaryText">
            5×5 Risk Matrix (Impact vs Probability)
          </h3>
          <div className="grid grid-cols-5 gap-1">
            {[5, 4, 3, 2, 1].map((impact) =>
              [1, 2, 3, 4, 5].map((prob) => {
                const count = risks.filter(
                  (r) => r.impact === impact && r.probability === prob
                ).length;
                const score = impact * prob;
                const cellColor =
                  score >= 16
                    ? 'bg-danger/20 border-danger/40 text-danger'
                    : score >= 9
                      ? 'bg-warning/20 border-warning/40 text-warning'
                      : 'bg-surface border-border text-secondaryText';
                return (
                  <div
                    key={`${impact}-${prob}`}
                    title={`Impact ${impact}, Probability ${prob}`}
                    className={`flex h-10 items-center justify-center rounded border font-mono text-xs ${cellColor}`}
                  >
                    {count > 0 ? count : ''}
                  </div>
                );
              })
            )}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-mutedText">
            <span>Low Prob (1)</span>
            <span>Probability →</span>
            <span>High Prob (5)</span>
          </div>
        </div>

        {/* Risk List */}
        <div className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-4 py-3 shadow-card">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <ShieldAlert className="h-4 w-4 text-warning" />
              Audit &amp; Operational Risks ({risks.length})
            </div>
            <div className="flex gap-2 text-xs">
              <select
                aria-label="Filter risks by severity"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="rounded border border-border bg-inputBg px-2 py-1"
              >
                <option value="">All severities</option>
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="medium">medium</option>
                <option value="low">low</option>
              </select>
              <select
                aria-label="Filter risks by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded border border-border bg-inputBg px-2 py-1"
              >
                <option value="">All statuses</option>
                <option value="open">open</option>
                <option value="mitigated">mitigated</option>
                <option value="accepted">accepted</option>
                <option value="resolved">resolved</option>
              </select>
            </div>
          </div>

          {risks.length === 0 ? (
            <div className="rounded-md border border-border bg-card p-6 text-center text-xs text-mutedText shadow-card">
              No risks recorded matching filters. Run Devil&apos;s Advocate audit in AI Planning.
            </div>
          ) : (
            <div className="space-y-3">
              {risks.map((r) => (
                <div
                  key={r._id}
                  className="rounded-md border border-border bg-card p-4 text-xs shadow-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primaryText">{r.title}</span>
                        <StatusBadge label={r.severity} tone={getVerificationTone(r.severity)} />
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-secondaryText">
                          {r.category}
                        </span>
                        {r.isAssumption && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-warning">
                            <AlertTriangle className="h-3 w-3" />
                            AI Audit Estimate
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-secondaryText">{r.description}</p>
                    </div>
                    <select
                      aria-label={`Resolution status for risk ${r.title}`}
                      value={r.status}
                      onChange={(e) =>
                        updateRiskMutation.mutate({
                          riskId: r._id,
                          status: e.target.value as RiskItem['status'],
                        })
                      }
                      className="rounded border border-border bg-inputBg px-2 py-1"
                    >
                      <option value="open">open</option>
                      <option value="mitigated">mitigated</option>
                      <option value="accepted">accepted</option>
                      <option value="resolved">resolved</option>
                    </select>
                  </div>
                  <div className="mt-3 grid gap-2 border-t border-border pt-2.5 sm:grid-cols-2">
                    <div>
                      <span className="font-medium text-success">Mitigation: </span>
                      <span className="text-secondaryText">{r.mitigation}</span>
                    </div>
                    <div>
                      <span className="font-medium text-warning">Contingency: </span>
                      <span className="text-secondaryText">{r.contingencyAction}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
