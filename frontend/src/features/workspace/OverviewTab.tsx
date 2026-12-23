import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { CheckCircle2, Calendar, MapPin, Users, Wallet } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem } from '../../types';
import { StatusBadge, getVerificationTone } from '../../components/ui/StatusBadge';
import { getChartColors, useTheme } from '../../hooks/useTheme';
import { formatCurrency, formatDateShort } from '../../utils/format';

export function OverviewTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const { isDark } = useTheme();
  const chart = getChartColors(isDark);
  const existing = event.postEventReport;

  const [actualAttendance, setActualAttendance] = useState(
    existing?.actualAttendance ?? event.guestCount
  );
  const [actualExpenses, setActualExpenses] = useState(existing?.actualExpenses ?? event.budget);
  const [completedTasksCount, setCompletedTasksCount] = useState(
    existing?.completedTasksCount ?? 0
  );
  const [delaysNotes, setDelaysNotes] = useState(existing?.delaysNotes ?? '');
  const [vendorNotes, setVendorNotes] = useState(existing?.vendorPerformanceNotes ?? '');
  const [guestFeedback, setGuestFeedback] = useState(existing?.guestFeedbackSummary ?? '');
  const [incidentsNotes, setIncidentsNotes] = useState(existing?.incidentsNotes ?? '');
  const [overallRating, setOverallRating] = useState(existing?.overallRating ?? 4);

  const postEventMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}/post-event`, {
        method: 'POST',
        body: JSON.stringify({
          actualAttendance: Number(actualAttendance),
          actualExpenses: Number(actualExpenses),
          completedTasksCount: Number(completedTasksCount),
          delaysNotes,
          vendorPerformanceNotes: vendorNotes,
          guestFeedbackSummary: guestFeedback,
          incidentsNotes,
          overallRating: Number(overallRating),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id] });
    },
  });

  const comparisonData = [
    {
      metric: 'Guests',
      Planned: event.guestCount,
      Actual: existing?.actualAttendance ?? actualAttendance,
    },
  ];
  const budgetComparisonData = [
    { metric: 'Budget', Planned: event.budget, Actual: existing?.actualExpenses ?? actualExpenses },
  ];

  return (
    <div className="space-y-6">
      {/* Event Profile */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 rounded-md border border-border bg-card p-5 shadow-card lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h2 className="text-base font-semibold">{event.name}</h2>
              <p className="text-xs text-secondaryText">
                {event.category} {event.style ? `· ${event.style}` : ''}
              </p>
            </div>
            <StatusBadge
              label={event.verificationStatus.replace(/_/g, ' ')}
              tone={getVerificationTone(event.verificationStatus)}
            />
          </div>

          <p className="text-xs leading-relaxed text-secondaryText">{event.description}</p>

          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded border border-border bg-surface p-3">
              <Calendar className="h-4 w-4 text-accent" />
              <div>
                <div className="text-mutedText">Date &amp; Hours</div>
                <div className="font-medium">
                  {formatDateShort(event.date)} · {event.startTime}–{event.endTime} (
                  {event.durationHours}h)
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded border border-border bg-surface p-3">
              <MapPin className="h-4 w-4 text-success" />
              <div>
                <div className="text-mutedText">Location</div>
                <div className="font-medium">
                  {event.location} ({event.isOutdoor ? 'Outdoor' : 'Indoor'})
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded border border-border bg-surface p-3">
              <Users className="h-4 w-4 text-accent" />
              <div>
                <div className="text-mutedText">Estimated Guests</div>
                <div className="font-mono font-medium">{event.guestCount}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded border border-border bg-surface p-3">
              <Wallet className="h-4 w-4 text-warning" />
              <div>
                <div className="text-mutedText">Total Budget</div>
                <div className="font-mono font-medium">
                  {formatCurrency(event.budget, event.currency)} (
                  {event.requirements?.emergencyReservePercent ?? 10}% reserve)
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Requirements Summary */}
        <div className="space-y-3 rounded-md border border-border bg-card p-5 text-xs shadow-card">
          <h3 className="font-semibold uppercase tracking-wider text-secondaryText">
            Operational Requirements
          </h3>
          <div>
            <div className="text-mutedText">Catering</div>
            <div className="mt-0.5 text-primaryText">
              {event.requirements?.catering || 'Standard'}
            </div>
          </div>
          <div>
            <div className="text-mutedText">Venue</div>
            <div className="mt-0.5 text-primaryText">{event.requirements?.venue || 'Standard'}</div>
          </div>
          <div>
            <div className="text-mutedText">Equipment</div>
            <div className="mt-0.5 text-primaryText">
              {event.requirements?.equipment?.length
                ? event.requirements.equipment.join(', ')
                : 'None specified'}
            </div>
          </div>
          <div>
            <div className="text-mutedText">Special Constraints</div>
            <div className="mt-0.5 text-primaryText">{event.requirements?.special || 'None'}</div>
          </div>
        </div>
      </div>

      {/* Post-Event Analytics */}
      <div className="rounded-md border border-border bg-card p-5 shadow-card">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h3 className="text-sm font-semibold">Post-Event Analytics &amp; Comparison</h3>
            <p className="mt-0.5 text-xs text-secondaryText">
              Record actual outcomes after event completion to compare against planned forecasts.
            </p>
          </div>
          {existing && <StatusBadge label={`Rated ${existing.overallRating}/5`} tone="success" />}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              postEventMutation.mutate();
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="post-attendance" className="mb-1 block text-secondaryText">
                  Actual Attendance
                </label>
                <input
                  id="post-attendance"
                  type="number"
                  min={0}
                  value={actualAttendance}
                  onChange={(e) => setActualAttendance(Number(e.target.value))}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor="post-expenses" className="mb-1 block text-secondaryText">
                  Actual Expenses ({event.currency})
                </label>
                <input
                  id="post-expenses"
                  type="number"
                  min={0}
                  value={actualExpenses}
                  onChange={(e) => setActualExpenses(Number(e.target.value))}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="post-tasks" className="mb-1 block text-secondaryText">
                  Completed Tasks Count
                </label>
                <input
                  id="post-tasks"
                  type="number"
                  min={0}
                  value={completedTasksCount}
                  onChange={(e) => setCompletedTasksCount(Number(e.target.value))}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor="post-rating" className="mb-1 block text-secondaryText">
                  Overall Rating (1–5)
                </label>
                <input
                  id="post-rating"
                  type="number"
                  min={1}
                  max={5}
                  value={overallRating}
                  onChange={(e) => setOverallRating(Number(e.target.value))}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <input
              aria-label="Schedule delays or timing notes"
              placeholder="Schedule delays or timing notes"
              value={delaysNotes}
              onChange={(e) => setDelaysNotes(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
            <input
              aria-label="Vendor performance notes"
              placeholder="Vendor performance notes"
              value={vendorNotes}
              onChange={(e) => setVendorNotes(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
            <input
              aria-label="Guest feedback summary"
              placeholder="Guest feedback summary"
              value={guestFeedback}
              onChange={(e) => setGuestFeedback(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
            <input
              aria-label="Incidents notes"
              placeholder="Incidents or safety notes (optional)"
              value={incidentsNotes}
              onChange={(e) => setIncidentsNotes(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />

            <button
              type="submit"
              disabled={postEventMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-semibold text-accentFg hover:bg-accentHover"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {postEventMutation.isPending ? 'Saving...' : 'Save Post-Event Report'}
            </button>
          </form>

          <div className="space-y-4">
            <p className="sr-only">
              Planned vs actual summary: {event.guestCount} planned guests vs{' '}
              {existing?.actualAttendance ?? actualAttendance} actual attendance;{' '}
              {formatCurrency(event.budget, event.currency)} planned budget vs{' '}
              {formatCurrency(existing?.actualExpenses ?? actualExpenses, event.currency)} actual
              expenses.
            </p>
            <div
              className="grid h-48 grid-cols-2 gap-3"
              role="region"
              aria-label="Planned versus actual metrics charts"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparisonData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="metric" stroke={chart.axis} fontSize={11} />
                  <YAxis stroke={chart.axis} fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chart.tooltipBg,
                      borderColor: chart.tooltipBorder,
                      color: chart.tooltipText,
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="Planned" fill={chart.accent} />
                  <Bar dataKey="Actual" fill={chart.success} />
                </BarChart>
              </ResponsiveContainer>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={budgetComparisonData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="metric" stroke={chart.axis} fontSize={11} />
                  <YAxis stroke={chart.axis} fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chart.tooltipBg,
                      borderColor: chart.tooltipBorder,
                      color: chart.tooltipText,
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="Planned" fill={chart.accent} />
                  <Bar dataKey="Actual" fill={chart.warning} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {existing?.recommendations && existing.recommendations.length > 0 && (
              <div className="rounded border border-border bg-inputBg p-3 text-xs">
                <div className="font-medium text-success">Post-Event Recommendations</div>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-secondaryText">
                  {existing.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
