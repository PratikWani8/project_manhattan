import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Users, Calendar, Cpu, CheckCircle2, XCircle, Activity } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { AppLayout } from '../layouts/AppLayout';
import { MetricCard } from '../components/ui/MetricCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ErrorView } from '../components/ErrorView';
import { apiRequest, classifyErrorKind } from '../services/api';
import { getChartColors, useTheme } from '../hooks/useTheme';
import { usePageMeta } from '../hooks/usePageMeta';
import { ActivityLogItem } from '../types';
import { formatDateShort, formatDateTimeShort } from '../utils/format';

interface AdminOverviewResponse {
  stats: {
    totalUsers: number;
    totalEvents: number;
    activeExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
  };
  agentBreakdown: Array<{
    _id: string;
    totalRuns: number;
    avgDurationMs: number;
    failedCount: number;
  }>;
  eventsByStatus: Array<{ _id: string; count: number }>;
  recentActivity: ActivityLogItem[];
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: 'admin' | 'organizer';
    isDemo: boolean;
    createdAt: string;
  }>;
}

export function AdminDashboardPage() {
  usePageMeta({
    title: 'Admin Console · ThreeShots',
    description: 'Platform administration console.',
    noIndex: true,
  });
  const queryClient = useQueryClient();
  const { isDark } = useTheme();
  const chart = getChartColors(isDark);

  const adminQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => apiRequest<AdminOverviewResponse>('/api/admin/overview'),
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: 'admin' | 'organizer' }) =>
      apiRequest(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const data = adminQuery.data;

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Operations', to: '/dashboard' }, { label: 'Admin Console' }]}
    >
      <div className="space-y-6">
        <div className="border-b border-border pb-4">
          <h1 className="text-xl font-semibold tracking-tight">Platform Administration</h1>
          <p className="mt-1 text-xs text-secondaryText">
            System-wide user accounts, event counts, and multi-agent execution telemetry.
          </p>
        </div>

        {roleMutation.isError && (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
          >
            Failed to update user role.
          </div>
        )}

        {adminQuery.isLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="h-40 animate-pulse rounded-md border border-border bg-card shadow-card"
          >
            <span className="sr-only">Loading administrative analytics...</span>
          </div>
        ) : adminQuery.isError ? (
          <ErrorView
            compact
            kind={classifyErrorKind(adminQuery.error)}
            onRetry={() => adminQuery.refetch()}
          />
        ) : (
          data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <MetricCard
                  label="Registered Users"
                  value={data.stats.totalUsers}
                  icon={<Users className="h-4 w-4" />}
                />
                <MetricCard
                  label="Total Events"
                  value={data.stats.totalEvents}
                  icon={<Calendar className="h-4 w-4" />}
                />
                <MetricCard
                  label="Active Executions"
                  value={data.stats.activeExecutions}
                  tone="accent"
                  icon={<Cpu className="h-4 w-4" />}
                />
                <MetricCard
                  label="Completed Runs"
                  value={data.stats.completedExecutions}
                  tone="success"
                  icon={<CheckCircle2 className="h-4 w-4" />}
                />
                <MetricCard
                  label="Failed Runs"
                  value={data.stats.failedExecutions}
                  tone={data.stats.failedExecutions > 0 ? 'danger' : 'default'}
                  icon={<XCircle className="h-4 w-4" />}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {/* Agent Execution Analytics Chart */}
                <div className="rounded-md border border-border bg-card p-4 shadow-card">
                  <h2 className="mb-4 text-xs font-semibold uppercase tracking-wider text-secondaryText">
                    Agent Execution Breakdown
                  </h2>
                  {data.agentBreakdown.length === 0 ? (
                    <p className="py-12 text-center text-xs text-mutedText">
                      No agent executions yet.
                    </p>
                  ) : (
                    <div
                      className="h-64"
                      role="region"
                      aria-label="Agent execution breakdown chart"
                    >
                      <p className="sr-only">
                        {data.agentBreakdown
                          .map(
                            (b) => `${b._id}: ${b.totalRuns} total runs, ${b.failedCount} failed`
                          )
                          .join('; ')}
                      </p>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={data.agentBreakdown.map((b) => ({
                            agent: b._id,
                            runs: b.totalRuns,
                            failed: b.failedCount,
                            avgMs: Math.round(b.avgDurationMs || 0),
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                          <XAxis dataKey="agent" stroke={chart.axis} fontSize={11} />
                          <YAxis stroke={chart.axis} fontSize={11} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: chart.tooltipBg,
                              borderColor: chart.tooltipBorder,
                              fontSize: '12px',
                              color: chart.tooltipText,
                            }}
                          />
                          <Bar
                            dataKey="runs"
                            name="Total Runs"
                            fill={chart.accent}
                            radius={[3, 3, 0, 0]}
                          />
                          <Bar
                            dataKey="failed"
                            name="Failed"
                            fill={chart.danger}
                            radius={[3, 3, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Recent Platform Activity */}
                <div className="rounded-md border border-border bg-card p-4 shadow-card">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-secondaryText">
                      Recent Platform Activity
                    </h2>
                    <Activity className="h-3.5 w-3.5 text-mutedText" />
                  </div>
                  <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                    {data.recentActivity.map((act) => (
                      <div key={act._id} className="border-l-2 border-border pl-3 text-xs">
                        <div className="font-medium text-primaryText">
                          {act.action}{' '}
                          <span className="font-normal text-secondaryText">— {act.details}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-mutedText">
                          {act.actor} · {formatDateTimeShort(act.timestamp)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* User Management Table */}
              <div className="rounded-md border border-border bg-card shadow-card">
                <div className="border-b border-border px-4 py-3">
                  <h2 className="text-sm font-medium">Registered Users</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-sidebar text-[11px] uppercase tracking-wider text-mutedText">
                      <tr>
                        <th scope="col" className="px-4 py-2.5">
                          Name
                        </th>
                        <th scope="col" className="px-4 py-2.5">
                          Email
                        </th>
                        <th scope="col" className="px-4 py-2.5">
                          Type
                        </th>
                        <th scope="col" className="px-4 py-2.5">
                          Joined
                        </th>
                        <th scope="col" className="px-4 py-2.5">
                          Role
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.users.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3 font-medium text-primaryText">{u.name}</td>
                          <td className="px-4 py-3 text-secondaryText">{u.email}</td>
                          <td className="px-4 py-3">
                            <StatusBadge
                              label={u.isDemo ? 'Demo' : 'Standard'}
                              tone={u.isDemo ? 'warning' : 'neutral'}
                            />
                          </td>
                          <td className="px-4 py-3 text-secondaryText">
                            {formatDateShort(u.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <select
                              aria-label={`Role for ${u.name}`}
                              value={u.role}
                              disabled={roleMutation.isPending}
                              onChange={(e) =>
                                roleMutation.mutate({
                                  userId: u.id,
                                  role: e.target.value as 'admin' | 'organizer',
                                })
                              }
                              className="rounded border border-border bg-inputBg px-2 py-1 text-xs text-primaryText"
                            >
                              <option value="organizer">organizer</option>
                              <option value="admin">admin</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )
        )}
      </div>
    </AppLayout>
  );
}
