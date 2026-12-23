import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Play, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest, ApiError } from '../../services/api';
import { EventItem, SimulationItem } from '../../types';
import { StatusBadge, getVerificationTone } from '../../components/ui/StatusBadge';
import { formatCurrency, formatDateTimeShort } from '../../utils/format';

export function SimulationTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();

  const [name, setName] = useState('Guest Surge / Tighter Budget Scenario');
  const [guestCount, setGuestCount] = useState(event.guestCount);
  const [budget, setBudget] = useState(event.budget);
  const [date, setDate] = useState(event.date.split('T')[0]);
  const [durationHours, setDurationHours] = useState(event.durationHours);
  const [location, setLocation] = useState(event.location);
  const [isOutdoor, setIsOutdoor] = useState(event.isOutdoor);
  const [cateringNotes, setCateringNotes] = useState(event.requirements?.catering || '');
  const [resourceNotes, setResourceNotes] = useState(
    (event.requirements?.equipment || []).join(', ')
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const simsQuery = useQuery({
    queryKey: ['event', event._id, 'simulations'],
    queryFn: () =>
      apiRequest<{ simulations: SimulationItem[] }>(`/api/events/${event._id}/simulations`),
  });

  const runSimMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ simulation: SimulationItem }>(`/api/events/${event._id}/simulations`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          guestCount: Number(guestCount),
          budget: Number(budget),
          date,
          durationHours: Number(durationHours),
          location,
          isOutdoor,
          cateringNotes,
          resourceNotes,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'simulations'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Simulation failed'),
  });

  const applyMutation = useMutation({
    mutationFn: (simulationId: string) =>
      apiRequest(`/api/events/${event._id}/simulations/${simulationId}/apply`, {
        method: 'POST',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to apply simulation'),
  });

  const simulations = simsQuery.data?.simulations || [];

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div className="flex items-center gap-2 rounded border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Isolated Scenario Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSimMutation.mutate();
        }}
        className="space-y-4 rounded-md border border-border bg-card p-5 text-xs shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <GitBranch className="h-4 w-4 text-accent" />
              What-If Simulation Lab
            </div>
            <p className="mt-0.5 text-secondaryText">
              Test constraint changes in isolation. Your live event remains untouched unless you
              click Approve &amp; Apply.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setName('Guest Surge (+50% Guests)');
                setGuestCount(Math.round(event.guestCount * 1.5));
                setBudget(event.budget);
              }}
              className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondaryText hover:text-primaryText"
            >
              Preset: +50% Guests
            </button>
            <button
              type="button"
              onClick={() => {
                setName('Budget Cut (-20%)');
                setGuestCount(event.guestCount);
                setBudget(Math.round(event.budget * 0.8));
              }}
              className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondaryText hover:text-primaryText"
            >
              Preset: -20% Budget
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="sim-name" className="mb-1 block text-secondaryText">
              Scenario Name
            </label>
            <input
              id="sim-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="sim-guests" className="mb-1 block text-secondaryText">
              Simulated Guests (Orig: {event.guestCount})
            </label>
            <input
              id="sim-guests"
              type="number"
              required
              min={1}
              value={guestCount}
              onChange={(e) => setGuestCount(Number(e.target.value))}
              className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label htmlFor="sim-budget" className="mb-1 block text-secondaryText">
              Simulated Budget ({event.currency}, Orig:{' '}
              {formatCurrency(event.budget, event.currency)})
            </label>
            <input
              id="sim-budget"
              type="number"
              required
              min={0}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="sim-date" className="mb-1 block text-secondaryText">
              Date
            </label>
            <input
              id="sim-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-2 py-2"
            />
          </div>
          <div>
            <label htmlFor="sim-duration" className="mb-1 block text-secondaryText">
              Duration (hrs)
            </label>
            <input
              id="sim-duration"
              type="number"
              step="0.5"
              value={durationHours}
              onChange={(e) => setDurationHours(Number(e.target.value))}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sim-location" className="mb-1 block text-secondaryText">
              Location / Venue Alternative
            </label>
            <input
              id="sim-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <input
            placeholder="Simulated catering constraints"
            value={cateringNotes}
            onChange={(e) => setCateringNotes(e.target.value)}
            className="rounded border border-border bg-inputBg px-3 py-2"
          />
          <input
            placeholder="Simulated equipment / resource availability"
            value={resourceNotes}
            onChange={(e) => setResourceNotes(e.target.value)}
            className="rounded border border-border bg-inputBg px-3 py-2"
          />
        </div>

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-secondaryText">
            <input
              type="checkbox"
              checked={isOutdoor}
              onChange={(e) => setIsOutdoor(e.target.checked)}
            />
            Outdoor location
          </label>
          <button
            type="submit"
            disabled={runSimMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 font-semibold text-accentFg hover:bg-accentHover disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5" />
            {runSimMutation.isPending ? 'Running Agent Simulation...' : 'Run Isolated Simulation'}
          </button>
        </div>
      </form>

      {/* Scenario Comparison List */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-secondaryText">
          Saved Scenarios ({simulations.length})
        </h3>
        {simulations.length === 0 ? (
          <div className="rounded-md border border-border bg-card p-6 text-center text-xs text-mutedText shadow-card">
            No simulations run yet. Adjust constraints above and click Run Isolated Simulation.
          </div>
        ) : (
          simulations.map((sim) => (
            <div
              key={sim._id}
              className="rounded-md border border-border bg-card p-4 text-xs shadow-card"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-primaryText">{sim.name}</span>
                    <StatusBadge
                      label={sim.status}
                      tone={sim.status === 'approved' ? 'success' : getVerificationTone(sim.status)}
                    />
                    {sim.comparison && (
                      <StatusBadge
                        label={sim.comparison.feasible ? 'Feasible' : 'Constrained'}
                        tone={sim.comparison.feasible ? 'success' : 'warning'}
                      />
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-mutedText">
                    Created {formatDateTimeShort(sim.createdAt)}
                  </div>
                </div>

                {sim.status === 'completed' && (
                  <button
                    type="button"
                    disabled={applyMutation.isPending}
                    onClick={() => applyMutation.mutate(sim._id)}
                    className="inline-flex items-center gap-1.5 rounded bg-success px-3 py-1.5 font-semibold text-successFg hover:opacity-90"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve &amp; Apply to Event
                  </button>
                )}
              </div>

              {sim.comparison && (
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <div className="rounded border border-border bg-surface p-2.5">
                    <div className="text-mutedText">Guest Change</div>
                    <div className="mt-1 font-mono text-primaryText">
                      {sim.originalConstraints.guestCount} → {sim.modifiedConstraints.guestCount} (
                      {sim.comparison.guestDelta >= 0
                        ? `+${sim.comparison.guestDelta}`
                        : sim.comparison.guestDelta}
                      )
                    </div>
                  </div>
                  <div className="rounded border border-border bg-surface p-2.5">
                    <div className="text-mutedText">Budget Change</div>
                    <div className="mt-1 font-mono text-primaryText">
                      {formatCurrency(sim.originalConstraints.budget, event.currency)} →{' '}
                      {formatCurrency(sim.modifiedConstraints.budget, event.currency)}
                    </div>
                  </div>
                  <div className="rounded border border-border bg-surface p-2.5">
                    <div className="text-mutedText">Per-Guest Budget</div>
                    <div className="mt-1 font-mono text-primaryText">
                      {formatCurrency(sim.comparison.perGuestBudgetOriginal, event.currency)} →{' '}
                      {formatCurrency(sim.comparison.perGuestBudgetSimulated, event.currency)}
                    </div>
                  </div>
                  <div className="rounded border border-border bg-surface p-2.5">
                    <div className="text-mutedText">Audit Verdict</div>
                    <div className="mt-1 text-secondaryText">
                      {sim.generatedPlan?.verificationStatus?.replace(/_/g, ' ') || '—'}
                    </div>
                  </div>
                </div>
              )}

              {sim.comparison?.summary && (
                <p className="mt-3 text-secondaryText">{sim.comparison.summary}</p>
              )}

              {sim.comparison &&
                Array.isArray(sim.comparison.warnings) &&
                sim.comparison.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-warning">
                  {sim.comparison.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
