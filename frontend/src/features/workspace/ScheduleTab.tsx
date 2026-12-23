import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem, ScheduleActivity, ScheduleDoc } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Modal } from '../../components/ui/Modal';
import { getChartColors, useTheme } from '../../hooks/useTheme';

export function ScheduleTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const { isDark } = useTheme();
  const calColors = getChartColors(isDark);
  const [editing, setEditing] = useState<ScheduleActivity | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [form, setForm] = useState<Omit<ScheduleActivity, 'id'>>({
    title: '',
    description: '',
    date: event.date.split('T')[0],
    startTime: event.startTime,
    endTime: event.endTime,
    durationMinutes: 60,
    assignedRole: 'Coordinator',
    priority: 'medium',
    dependencies: [],
    exclusiveResources: [],
    isPreparation: false,
  });
  const [resourcesText, setResourcesText] = useState('');

  const scheduleQuery = useQuery({
    queryKey: ['event', event._id, 'schedule'],
    queryFn: () => apiRequest<{ schedule: ScheduleDoc }>(`/api/events/${event._id}/schedule`),
  });

  const saveMutation = useMutation({
    mutationFn: (activities: ScheduleActivity[]) =>
      apiRequest<{ schedule: ScheduleDoc }>(`/api/events/${event._id}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify({ activities }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id] });
      setEditing(null);
      setShowAdd(false);
    },
  });

  const validateMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}/schedule/validate`, {
        method: 'POST',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'schedule'] });
    },
  });

  const schedule = scheduleQuery.data?.schedule;
  const activities = schedule?.activities || [];
  const conflicts = schedule?.conflicts || [];

  const calendarEvents = activities.map((act) => {
    const hasConflict = conflicts.some((c) => c.activityAId === act.id || c.activityBId === act.id);
    return {
      id: act.id,
      title: `${act.title} (${act.assignedRole})`,
      start: `${act.date}T${act.startTime}:00`,
      end: `${act.date}T${act.endTime}:00`,
      backgroundColor: hasConflict
        ? `${calColors.danger}22`
        : act.isPreparation
          ? `${calColors.warning}1A`
          : `${calColors.accent}1A`,
      borderColor: hasConflict
        ? calColors.danger
        : act.isPreparation
          ? calColors.warning
          : calColors.accent,
    };
  });

  const handleSaveActivity = (e: React.FormEvent) => {
    e.preventDefault();
    const resources = resourcesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editing) {
      const updated = activities.map((a) =>
        a.id === editing.id ? { ...form, id: editing.id, exclusiveResources: resources } : a
      );
      saveMutation.mutate(updated);
    } else {
      const newAct: ScheduleActivity = {
        ...form,
        id: `S-${Date.now().toString().slice(-5)}`,
        exclusiveResources: resources,
      };
      saveMutation.mutate([...activities, newAct]);
    }
  };

  const openEdit = (act: ScheduleActivity) => {
    setEditing(act);
    setForm({
      title: act.title,
      description: act.description,
      date: act.date,
      startTime: act.startTime,
      endTime: act.endTime,
      durationMinutes: act.durationMinutes,
      assignedRole: act.assignedRole,
      priority: act.priority,
      dependencies: act.dependencies,
      exclusiveResources: act.exclusiveResources,
      isPreparation: act.isPreparation,
    });
    setResourcesText(act.exclusiveResources.join(', '));
    setShowAdd(true);
  };

  const openNew = () => {
    setEditing(null);
    setForm({
      title: '',
      description: '',
      date: event.date.split('T')[0],
      startTime: event.startTime,
      endTime: event.endTime,
      durationMinutes: 60,
      assignedRole: 'Coordinator',
      priority: 'medium',
      dependencies: [],
      exclusiveResources: [],
      isPreparation: false,
    });
    setResourcesText('');
    setShowAdd(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4 shadow-card">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold">Intelligent Event Schedule</h2>
          <StatusBadge
            label={conflicts.length === 0 ? 'Conflict-free' : `${conflicts.length} Conflict(s)`}
            tone={conflicts.length === 0 ? 'success' : 'danger'}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => validateMutation.mutate()}
            disabled={validateMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3 py-1.5 text-xs text-primaryText hover:border-accent/50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${validateMutation.isPending ? 'animate-spin' : ''}`}
            />
            Revalidate Schedule
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Activity
          </button>
        </div>
      </div>

      {/* Deterministic Conflict Panel */}
      {conflicts.length > 0 && (
        <div className="space-y-2 rounded-md border border-danger/30 bg-danger/10 p-4 text-xs text-danger">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Deterministic Exclusive-Resource / Timing Conflicts Detected
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {conflicts.map((c, idx) => (
              <li key={idx}>{c.reason}</li>
            ))}
          </ul>
        </div>
      )}

      {/* FullCalendar View */}
      <div className="rounded-md border border-border bg-card p-4 shadow-card">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="listWeek"
          initialDate={event.date.split('T')[0]}
          buttonIcons={false}
          buttonText={{
            prev: 'Prev',
            next: 'Next',
            today: 'Today',
            dayGridMonth: 'Month',
            timeGridDay: 'Day',
            listWeek: 'List',
          }}
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridDay,listWeek',
          }}
          events={calendarEvents}
          height="auto"
          eventClick={(info) => {
            const found = activities.find((a) => a.id === info.event.id);
            if (found) openEdit(found);
          }}
        />
      </div>

      {/* Activity Table with Exclusive Resources */}
      <div className="rounded-md border border-border bg-card shadow-card">
        <div className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-secondaryText">
          Scheduled &amp; Preparation Timeline ({activities.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-sidebar text-[11px] uppercase text-mutedText">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Activity
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Date &amp; Time
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Role
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Exclusive Resources
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Type
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {activities.map((act) => (
                <tr key={act.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-primaryText">{act.title}</div>
                    {act.description && (
                      <div className="text-[11px] text-mutedText">{act.description}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-secondaryText">
                    {act.date} · {act.startTime}–{act.endTime}
                  </td>
                  <td className="px-4 py-3 text-secondaryText">{act.assignedRole}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {act.exclusiveResources.length === 0 ? (
                        <span className="text-mutedText">None</span>
                      ) : (
                        act.exclusiveResources.map((r) => (
                          <span
                            key={r}
                            className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-secondaryText"
                          >
                            {r}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={act.isPreparation ? 'Prep' : 'Event Day'}
                      tone={act.isPreparation ? 'warning' : 'accent'}
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(act)}
                        className="text-accentText hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove activity ${act.title}`}
                        onClick={() =>
                          saveMutation.mutate(activities.filter((a) => a.id !== act.id))
                        }
                        className="text-danger hover:opacity-80"
                        title="Remove activity"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Activity Modal */}
      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        labelledBy="schedule-modal-title"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveActivity} className="space-y-3">
          <h3 id="schedule-modal-title" className="text-sm font-semibold">
            {editing ? 'Edit Activity' : 'Add Schedule Activity'}
          </h3>
          <div>
            <label htmlFor="sch-title" className="mb-1 block text-secondaryText">
              Title
            </label>
            <input
              id="sch-title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full rounded border border-border bg-inputBg px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sch-date" className="mb-1 block text-secondaryText">
                Date
              </label>
              <input
                id="sch-date"
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full rounded border border-border bg-inputBg px-2 py-2"
              />
            </div>
            <div>
              <label htmlFor="sch-start" className="mb-1 block text-secondaryText">
                Start
              </label>
              <input
                id="sch-start"
                type="time"
                required
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className="w-full rounded border border-border bg-inputBg px-2 py-2"
              />
            </div>
            <div>
              <label htmlFor="sch-end" className="mb-1 block text-secondaryText">
                End
              </label>
              <input
                id="sch-end"
                type="time"
                required
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                className="w-full rounded border border-border bg-inputBg px-2 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sch-role" className="mb-1 block text-secondaryText">
                Assigned Role
              </label>
              <input
                id="sch-role"
                value={form.assignedRole}
                onChange={(e) => setForm({ ...form, assignedRole: e.target.value })}
                className="w-full rounded border border-border bg-inputBg px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="sch-res" className="mb-1 block text-secondaryText">
                Exclusive Resources (comma-sep)
              </label>
              <input
                id="sch-res"
                value={resourcesText}
                onChange={(e) => setResourcesText(e.target.value)}
                placeholder="Main Stage, AV Rig"
                className="w-full rounded border border-border bg-inputBg px-3 py-2"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-secondaryText">
            <input
              type="checkbox"
              checked={form.isPreparation}
              onChange={(e) => setForm({ ...form, isPreparation: e.target.checked })}
            />
            Preparation task (can run outside event-day hours)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded border border-border px-3 py-1.5 text-secondaryText"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-1.5 font-semibold text-accentFg hover:bg-accentHover"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Save &amp; Validate
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
