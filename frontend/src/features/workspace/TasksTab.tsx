import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, CheckSquare, Search } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem, ScheduleDoc, TaskItem } from '../../types';
import { StatusBadge, getVerificationTone } from '../../components/ui/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { exportRowsToCsv, formatDateShort } from '../../utils/format';
import { useDebounce } from '../../hooks/useDebounce';

export function TasksTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebounce(searchTerm, 200);
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'critical' | 'high' | 'medium' | 'low'>('medium');
  const [assignedRole, setAssignedRole] = useState('Event Coordinator');
  const [deadline, setDeadline] = useState('');

  const tasksQuery = useQuery({
    queryKey: ['event', event._id, 'tasks'],
    queryFn: () => apiRequest<{ tasks: TaskItem[] }>(`/api/events/${event._id}/tasks`),
  });

  const scheduleQuery = useQuery({
    queryKey: ['event', event._id, 'schedule'],
    queryFn: () => apiRequest<{ schedule: ScheduleDoc }>(`/api/events/${event._id}/schedule`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          priority,
          assignedRole,
          deadline: deadline || undefined,
        }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'tasks'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskItem['status'] }) =>
      apiRequest(`/api/events/${event._id}/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'tasks'] });
    },
  });

  const checklistMutation = useMutation({
    mutationFn: ({ stepId, completed }: { stepId: string; completed: boolean }) =>
      apiRequest(`/api/events/${event._id}/checklist/${stepId}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'schedule'] });
    },
  });

  const tasks = useMemo(() => tasksQuery.data?.tasks || [], [tasksQuery.data?.tasks]);
  const checklist = scheduleQuery.data?.schedule?.executionChecklist || [];

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.assignedRole.toLowerCase().includes(q) &&
        !t.externalId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, statusFilter, priorityFilter, debouncedSearch]);

  const handleExportCsv = () => {
    exportRowsToCsv(
      `${event.name.replace(/\s+/g, '_')}_tasks.csv`,
      ['ID', 'Title', 'Priority', 'Status', 'Role', 'Deadline', 'Dependencies', 'Resources'],
      tasks.map((t) => [
        t.externalId,
        t.title,
        t.priority,
        t.status,
        t.assignedRole,
        formatDateShort(t.deadline),
        t.dependencies.join('; '),
        t.resources.join('; '),
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-mutedText"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search tasks"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search tasks or roles..."
              className="w-48 rounded border border-border bg-inputBg py-1.5 pl-8 pr-2.5 text-xs placeholder-mutedText"
            />
          </div>

          <select
            aria-label="Filter tasks by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded border border-border bg-inputBg px-2.5 py-1.5 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="blocked">Blocked</option>
          </select>

          <select
            aria-label="Filter tasks by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded border border-border bg-inputBg px-2.5 py-1.5 text-xs"
          >
            <option value="all">All priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={tasks.length === 0}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3 py-1.5 text-xs text-primaryText disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Task
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          title="No tasks matching filters"
          description="Run AI Planning to generate a dependency-aware task breakdown or add a task manually."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card shadow-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-sidebar text-[11px] uppercase text-mutedText">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  ID
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Task
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Priority
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Owner
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Dependencies
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Deadline
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((t) => (
                <tr key={t._id} className="hover:bg-surface/40">
                  <td className="px-4 py-3 font-mono text-mutedText">{t.externalId}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-primaryText">{t.title}</div>
                    {t.description && (
                      <div className="mt-0.5 text-[11px] text-secondaryText">{t.description}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={t.priority} tone={getVerificationTone(t.priority)} />
                  </td>
                  <td className="px-4 py-3 text-secondaryText">{t.assignedRole}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-mutedText">
                    {t.dependencies.length > 0 ? t.dependencies.join(', ') : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-secondaryText">
                    {formatDateShort(t.deadline)}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Status for ${t.title}`}
                      value={t.status}
                      onChange={(e) =>
                        updateMutation.mutate({
                          taskId: t._id,
                          status: e.target.value as TaskItem['status'],
                        })
                      }
                      className="rounded border border-border bg-inputBg px-2 py-1 text-xs"
                    >
                      <option value="pending">pending</option>
                      <option value="in_progress">in_progress</option>
                      <option value="completed">completed</option>
                      <option value="blocked">blocked</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Workhorse Execution Checklist */}
      {checklist.length > 0 && (
        <div className="rounded-md border border-border bg-card p-4 shadow-card">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-secondaryText">
            Workhorse Actionable Checklist ({checklist.filter((c) => c.completed).length}/
            {checklist.length} done)
          </h3>
          <ul className="space-y-2 text-xs">
            {checklist.map((item) => (
              <li
                key={item.stepId}
                className="flex items-center justify-between gap-3 rounded border border-border bg-surface/60 px-3 py-2"
              >
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={item.completed}
                    onChange={(e) =>
                      checklistMutation.mutate({ stepId: item.stepId, completed: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-border"
                  />
                  <span
                    className={item.completed ? 'line-through text-mutedText' : 'text-primaryText'}
                  >
                    {item.action}
                  </span>
                </label>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-mutedText">
                  {item.taskRef && <span className="font-mono">{item.taskRef}</span>}
                  <span>{item.ownerRole}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal open={showAdd} onClose={() => setShowAdd(false)} labelledBy="add-task-title">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <h3 id="add-task-title" className="text-sm font-semibold">
            Add Operational Task
          </h3>
          <input
            aria-label="Task title"
            required
            placeholder="Task title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />
          <textarea
            aria-label="Task description"
            rows={2}
            placeholder="Description & completion criteria"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              aria-label="Task priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as typeof priority)}
              className="rounded border border-border bg-inputBg px-2 py-2"
            >
              <option value="critical">critical</option>
              <option value="high">high</option>
              <option value="medium">medium</option>
              <option value="low">low</option>
            </select>
            <input
              aria-label="Task deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="rounded border border-border bg-inputBg px-2 py-2"
            />
          </div>
          <input
            aria-label="Assigned role"
            placeholder="Assigned role"
            value={assignedRole}
            onChange={(e) => setAssignedRole(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />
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
              disabled={createMutation.isPending}
              className="rounded bg-accent px-4 py-1.5 font-semibold text-accentFg hover:bg-accentHover"
            >
              Create Task
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
