import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Plus,
  Calendar,
  CheckSquare,
  Wallet,
  Activity,
  Clock,
  ArrowRight,
  Cpu,
} from 'lucide-react';
import { AppLayout } from '../layouts/AppLayout';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusBadge, getVerificationTone } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorView } from '../components/ErrorView';
import { apiRequest, classifyErrorKind } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { usePageMeta } from '../hooks/usePageMeta';
import { ActivityLogItem, EventItem, TaskItem } from '../types';
import { formatCurrency, formatDateShort, formatDateTimeShort } from '../utils/format';

interface DashboardOverviewResponse {
  stats: {
    totalEvents: number;
    upcomingEvents: number;
    completedEvents: number;
    pendingTasks: number;
    totalBudgetPool: number;
    totalAllocated: number;
    totalActualExpenses: number;
    budgetUtilizationPercent: number;
  };
  agentSystemStatus: {
    activeCount: number;
    recentExecutions: Array<{
      _id: string;
      eventId: string;
      agentType: string;
      status: string;
      durationMs: number;
      cycleNumber: number;
      createdAt: string;
    }>;
  };
  upcomingDeadlines: TaskItem[];
  recentEvents: EventItem[];
}

export function DashboardPage() {
  usePageMeta({
    title: 'Operations Dashboard · ThreeShots',
    description: 'Private organizer operations dashboard.',
    noIndex: true,
  });
  const { user } = useAuth();

  const overviewQuery = useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: () => apiRequest<DashboardOverviewResponse>('/api/dashboard/overview'),
  });

  const activityQuery = useQuery({
    queryKey: ['dashboard', 'activity'],
    queryFn: () => apiRequest<{ activity: ActivityLogItem[] }>('/api/dashboard/activity'),
  });

  const data = overviewQuery.data;

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Operations Dashboard' }]}
      actions={
        <Link
          to="/events/new"
          className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Event
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Welcome Header */}
        <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">
              Welcome back, {user?.name || 'Organizer'}
            </h1>
            <p className="mt-1 text-xs text-secondaryText">
              Live multi-agent event operations, deadlines, and financial utilization.
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2 text-xs text-secondaryText">
              <Cpu className="h-3.5 w-3.5 text-accent" />
              <span>Agent Engine:</span>
              <StatusBadge
                label={
                  data.agentSystemStatus.activeCount > 0
                    ? `${data.agentSystemStatus.activeCount} active`
                    : 'Standby'
                }
                tone={data.agentSystemStatus.activeCount > 0 ? 'accent' : 'success'}
                pulse={data.agentSystemStatus.activeCount > 0}
              />
            </div>
          )}
        </div>

        {overviewQuery.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-md border border-border bg-card shadow-card"
              />
            ))}
          </div>
        ) : overviewQuery.isError ? (
          <ErrorView
            compact
            kind={classifyErrorKind(overviewQuery.error)}
            onRetry={() => overviewQuery.refetch()}
          />
        ) : (
          data && (
            <>
              {/* KPI Grid */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <MetricCard
                  label="Total Events"
                  value={data.stats.totalEvents}
                  icon={<Calendar className="h-4 w-4" />}
                  subtext={`${data.stats.upcomingEvents} upcoming`}
                />
                <MetricCard
                  label="Upcoming Events"
                  value={data.stats.upcomingEvents}
                  tone="accent"
                  icon={<Clock className="h-4 w-4" />}
                />
                <MetricCard
                  label="Completed Events"
                  value={data.stats.completedEvents}
                  tone="success"
                />
                <MetricCard
                  label="Pending Tasks"
                  value={data.stats.pendingTasks}
                  tone={data.stats.pendingTasks > 0 ? 'warning' : 'default'}
                  icon={<CheckSquare className="h-4 w-4" />}
                />
                <MetricCard
                  label="Budget Utilization"
                  value={`${data.stats.budgetUtilizationPercent}%`}
                  subtext={`${formatCurrency(data.stats.totalAllocated)} / ${formatCurrency(data.stats.totalBudgetPool)}`}
                  icon={<Wallet className="h-4 w-4" />}
                />
              </div>

              {/* Recent Events Table */}
              <div className="rounded-md border border-border bg-card shadow-card">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <h2 className="text-sm font-medium">Your Events</h2>
                  <Link to="/events/new" className="text-xs text-accentText hover:underline">
                    + New event
                  </Link>
                </div>

                {data.recentEvents.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<Calendar className="h-5 w-5" />}
                      title="No events yet"
                      description="Create your first event to launch Mastermind, Workhorse, and Devil's Advocate."
                      action={
                        <Link
                          to="/events/new"
                          className="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-2 text-xs font-semibold text-accentFg hover:bg-accentHover"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Create Event
                        </Link>
                      }
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-sidebar text-[11px] uppercase tracking-wider text-mutedText">
                        <tr>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Event
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Category
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Date
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Guests
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Budget
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Verification
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium text-right">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {data.recentEvents.map((ev) => (
                          <tr key={ev._id} className="hover:bg-surface/60">
                            <td className="px-4 py-3 font-medium text-primaryText">
                              <Link to={`/events/${ev._id}`} className="hover:text-accentText">
                                {ev.name}
                              </Link>
                            </td>
                            <td className="px-4 py-3 text-secondaryText">{ev.category}</td>
                            <td className="px-4 py-3 text-secondaryText">
                              {formatDateShort(ev.date)}
                            </td>
                            <td className="px-4 py-3 text-secondaryText">{ev.guestCount}</td>
                            <td className="px-4 py-3 font-mono text-primaryText">
                              {formatCurrency(ev.budget, ev.currency)}
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge
                                label={ev.verificationStatus.replace(/_/g, ' ')}
                                tone={getVerificationTone(ev.verificationStatus)}
                              />
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Link
                                to={`/events/${ev._id}`}
                                className="inline-flex items-center gap-1 text-accentText hover:underline"
                              >
                                Workspace
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Lower 3-column panels */}
              <div className="grid gap-4 lg:grid-cols-3">
                {/* Upcoming Deadlines */}
                <div className="rounded-md border border-border bg-card p-4 shadow-card">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-secondaryText">
                      Upcoming Deadlines
                    </h3>
                    <Clock className="h-3.5 w-3.5 text-mutedText" />
                  </div>
                  {data.upcomingDeadlines.length === 0 ? (
                    <p className="text-xs text-mutedText">No pending task deadlines.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {data.upcomingDeadlines.map((t) => (
                        <li
                          key={t._id}
                          className="flex items-start justify-between gap-2 rounded border border-border bg-surface/60 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-primaryText">{t.title}</div>
                            <div className="mt-0.5 text-[11px] text-mutedText">
                              {t.assignedRole}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-warning">
                            {formatDateShort(t.deadline)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Agent System Status */}
                <div className="rounded-md border border-border bg-card p-4 shadow-card">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-secondaryText">
                      Recent Agent Executions
                    </h3>
                    <Cpu className="h-3.5 w-3.5 text-mutedText" />
                  </div>
                  {data.agentSystemStatus.recentExecutions.length === 0 ? (
                    <p className="text-xs text-mutedText">No agent executions recorded yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {data.agentSystemStatus.recentExecutions.slice(0, 6).map((ex) => (
                        <li
                          key={ex._id}
                          className="flex items-center justify-between rounded border border-border bg-surface/60 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <StatusBadge
                              label={ex.agentType.replace('_', ' ')}
                              tone={getVerificationTone(ex.status)}
                            />
                            <span className="text-[11px] text-mutedText">C{ex.cycleNumber}</span>
                          </div>
                          <span className="font-mono text-[11px] text-secondaryText">
                            {ex.durationMs ? `${ex.durationMs}ms` : ex.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Recent Activity */}
                <div className="rounded-md border border-border bg-card p-4 shadow-card">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-secondaryText">
                      Recent Activity
                    </h3>
                    <Activity className="h-3.5 w-3.5 text-mutedText" />
                  </div>
                  {!activityQuery.data || activityQuery.data.activity.length === 0 ? (
                    <p className="text-xs text-mutedText">No activity logs yet.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {activityQuery.data.activity.slice(0, 6).map((act) => (
                        <li key={act._id} className="border-l-2 border-border pl-3 text-xs">
                          <div className="font-medium text-primaryText">
                            {act.details || act.action}
                          </div>
                          <div className="mt-0.5 text-[11px] text-mutedText">
                            {act.actor} · {formatDateTimeShort(act.timestamp)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </div>
    </AppLayout>
  );
}
