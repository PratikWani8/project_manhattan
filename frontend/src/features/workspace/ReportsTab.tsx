import React from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileDown, Table } from 'lucide-react';
import { apiRequest } from '../../services/api';
import {
  AgentExecutionItem,
  BudgetDoc,
  EventItem,
  RiskItem,
  ScheduleDoc,
  TaskItem,
  VendorItem,
} from '../../types';
import {
  exportRowsToCsv,
  formatCurrency,
  formatDateShort,
  formatDateTimeShort,
  sanitizePdfText,
} from '../../utils/format';

interface ReportPayload {
  generatedAt: string;
  event: EventItem;
  tasks: TaskItem[];
  schedule: ScheduleDoc | null;
  budget: BudgetDoc | null;
  risks: RiskItem[];
  vendors: VendorItem[];
  guestSummary: {
    totalInvited: number;
    confirmed: number;
    checkedIn: number;
  };
  agentSummary: {
    totalExecutions: number;
    cycles: number;
    executions: AgentExecutionItem[];
  };
}

export function ReportsTab({ event }: { event: EventItem }) {
  const reportQuery = useQuery({
    queryKey: ['event', event._id, 'reports'],
    queryFn: () => apiRequest<ReportPayload>(`/api/events/${event._id}/reports`),
  });

  const logReportMutation = useMutation({
    mutationFn: () => apiRequest(`/api/events/${event._id}/reports/generate`, { method: 'POST' }),
  });

  const data = reportQuery.data;

  const downloadPdf = () => {
    if (!data) return;
    logReportMutation.mutate();

    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(sanitizePdfText(`ThreeShots Verified Event Report: ${data.event.name}`), 14, 18);
    doc.setFontSize(9);
    doc.text(
      sanitizePdfText(
        `Generated: ${formatDateTimeShort(data.generatedAt)} | Verification: ${data.event.verificationStatus.toUpperCase()}`
      ),
      14,
      25
    );

    // 1. Overview & 2. Requirements
    autoTable(doc, {
      startY: 30,
      head: [['Field', 'Value']],
      body: [
        ['Event Name', sanitizePdfText(data.event.name)],
        ['Category', sanitizePdfText(data.event.category)],
        [
          'Date & Window',
          `${formatDateShort(data.event.date)} (${data.event.startTime} - ${data.event.endTime})`,
        ],
        [
          'Location',
          sanitizePdfText(
            `${data.event.location} (${data.event.isOutdoor ? 'Outdoor' : 'Indoor'})`
          ),
        ],
        ['Estimated Guests', String(data.event.guestCount)],
        ['Total Budget', formatCurrency(data.event.budget, data.event.currency)],
        ['Verification Summary', sanitizePdfText(data.event.verificationSummary || '—')],
      ],
    });

    // 3. Schedule
    if (data.schedule && data.schedule.activities.length > 0) {
      autoTable(doc, {
        head: [['Activity', 'Date', 'Time', 'Role', 'Resources']],
        body: data.schedule.activities.map((a) => [
          a.title,
          a.date,
          `${a.startTime}-${a.endTime}`,
          a.assignedRole,
          a.exclusiveResources.join(', ') || 'None',
        ]),
      });
    }

    // 4. Budget
    if (data.budget) {
      autoTable(doc, {
        head: [['Category', 'Allocated', 'Estimated', 'Actual', 'Source']],
        body: data.budget.categories.map((c) => [
          c.category,
          formatCurrency(c.allocated, data.budget!.currency),
          formatCurrency(c.estimated, data.budget!.currency),
          formatCurrency(c.actual, data.budget!.currency),
          c.priceSource,
        ]),
      });
    }

    // 5. Tasks & 6. Resources
    if (data.tasks.length > 0) {
      autoTable(doc, {
        head: [['ID', 'Task', 'Priority', 'Owner', 'Status', 'Resources']],
        body: data.tasks.map((t) => [
          t.externalId,
          t.title,
          t.priority,
          t.assignedRole,
          t.status,
          t.resources.join(', ') || '—',
        ]),
      });
    }

    // 7. Risks & 8. Contingency
    if (data.risks.length > 0) {
      autoTable(doc, {
        head: [['Risk', 'Severity', 'Mitigation', 'Contingency']],
        body: data.risks.map((r) => [r.title, r.severity, r.mitigation, r.contingencyAction]),
      });
    }

    // 9. Agent Execution Summary & 10. Verification
    autoTable(doc, {
      head: [['Agent', 'Status', 'Cycle', 'Duration (ms)']],
      body: data.agentSummary.executions
        .slice(0, 12)
        .map((e) => [e.agentType, e.status, String(e.cycleNumber), String(e.durationMs)]),
    });

    doc.save(`${data.event.name.replace(/\s+/g, '_')}_Report.pdf`);
  };

  const downloadBudgetCsv = () => {
    if (!data?.budget) return;
    exportRowsToCsv(
      `${data.event.name.replace(/\s+/g, '_')}_budget.csv`,
      ['Category', 'Allocated', 'Estimated', 'Actual', 'Price Source', 'Notes'],
      data.budget.categories.map((c) => [
        c.category,
        c.allocated,
        c.estimated,
        c.actual,
        c.priceSource,
        c.notes || '',
      ])
    );
  };

  const downloadTasksCsv = () => {
    if (!data) return;
    exportRowsToCsv(
      `${data.event.name.replace(/\s+/g, '_')}_tasks.csv`,
      ['ID', 'Title', 'Priority', 'Status', 'Role', 'Dependencies', 'Resources'],
      data.tasks.map((t) => [
        t.externalId,
        t.title,
        t.priority,
        t.status,
        t.assignedRole,
        t.dependencies.join('; '),
        t.resources.join('; '),
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-5 shadow-card">
        <div>
          <h2 className="text-sm font-semibold">Event Report Generator</h2>
          <p className="mt-1 text-xs text-secondaryText">
            Export a verified 10-section PDF dossier or CSV financial and task datasets.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={downloadBudgetCsv}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3 py-2 text-xs text-primaryText"
          >
            <Table className="h-3.5 w-3.5" />
            Financial CSV
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={downloadTasksCsv}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3 py-2 text-xs text-primaryText"
          >
            <Table className="h-3.5 w-3.5" />
            Tasks CSV
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={downloadPdf}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg hover:bg-accentHover"
          >
            <FileDown className="h-3.5 w-3.5" />
            Download PDF Report
          </button>
        </div>
      </div>

      {data && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-md border border-border bg-card p-4 text-xs shadow-card">
            <div className="font-semibold text-primaryText">Report Contents Preview</div>
            <ul className="list-disc space-y-1 pl-5 text-secondaryText">
              <li>1. Event Overview &amp; 2. Requirements ({data.event.category})</li>
              <li>3. Final Schedule ({data.schedule?.activities.length || 0} activities)</li>
              <li>
                4. Budget Allocation (
                {formatCurrency(data.budget?.allocatedBudget || 0, data.event.currency)})
              </li>
              <li>5. Task Checklist &amp; 6. Resource Plan ({data.tasks.length} tasks)</li>
              <li>7. Risk Analysis &amp; 8. Contingency Plans ({data.risks.length} risks)</li>
              <li>
                9. Agent Executions ({data.agentSummary.totalExecutions} runs across{' '}
                {data.agentSummary.cycles} cycles)
              </li>
              <li>10. Verification Status: {data.event.verificationStatus}</li>
            </ul>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-card p-4 text-xs shadow-card">
            <div className="font-semibold text-primaryText">Operational Snapshot</div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded border border-border bg-surface p-2.5">
                <div className="text-mutedText">Guests Invited / Checked In</div>
                <div className="mt-1 font-mono text-primaryText">
                  {data.guestSummary.totalInvited} / {data.guestSummary.checkedIn}
                </div>
              </div>
              <div className="rounded border border-border bg-surface p-2.5">
                <div className="text-mutedText">Vendors Tracked</div>
                <div className="mt-1 font-mono text-primaryText">{data.vendors.length}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
