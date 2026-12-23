import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { AuthProvider } from '../hooks/useAuth';
import { ThemeProvider } from '../hooks/useTheme';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { AdminDashboardPage } from '../pages/AdminDashboardPage';
import { OverviewTab } from '../features/workspace/OverviewTab';
import { GuestsTab } from '../features/workspace/GuestsTab';
import { VendorsTab } from '../features/workspace/VendorsTab';
import { RiskAnalysisTab } from '../features/workspace/RiskAnalysisTab';
import { ReportsTab } from '../features/workspace/ReportsTab';
import { ScheduleTab } from '../features/workspace/ScheduleTab';
import { AgentControlCenterTab } from '../features/workspace/AgentControlCenterTab';
import { DigitalTwinTab } from '../features/workspace/DigitalTwinTab';
import { clampElementPosition } from '../features/workspace/digitalTwinUtils';
import { EventWorkspacePage } from '../pages/EventWorkspacePage';
import { EventItem } from '../types';

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

const sampleEvent: EventItem = {
  _id: '65f000000000000000000001',
  ownerId: '65f000000000000000000002',
  name: 'AI Summit 2026',
  category: 'Conference',
  description: 'Technical engineering conference',
  date: '2026-12-20T00:00:00.000Z',
  durationHours: 8,
  startTime: '09:00',
  endTime: '17:00',
  location: 'Bengaluru',
  isOutdoor: true,
  guestCount: 200,
  budget: 100000,
  currency: 'INR',
  requirements: {
    activities: ['Keynote'],
    catering: 'Buffet',
    venue: 'Auditorium',
    equipment: ['Projector'],
    special: '',
    budgetPriorities: ['Venue'],
    emergencyReservePercent: 10,
  },
  status: 'planned',
  verificationStatus: 'verified',
  venueLayout: { widthMeters: 30, depthMeters: 20, elements: [] },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('Workspace Modules, Admin Console, Routing & Accessibility Audits', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users via ProtectedRoute and renders ForgotPasswordPage cleanly', async () => {
    const view = renderWithProviders(
      <Routes>
        <Route
          path="/protected"
          element={
            <ProtectedRoute>
              <div>Secret Workspace</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<div>Login Screen</div>} />
        <Route path="/forgot" element={<ForgotPasswordPage />} />
      </Routes>,
      ['/protected']
    );

    expect(await screen.findByText('Login Screen')).toBeInTheDocument();

    const forgotView = renderWithProviders(<ForgotPasswordPage />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Account Email/i), 'alex@example.com');
    await user.click(screen.getByRole('button', { name: /Request password reset/i }));
    expect(await screen.findByText('Request recorded')).toBeInTheDocument();
    expect((await axe.run(forgotView.container)).violations).toEqual([]);
    view.unmount();
  });

  it('renders OverviewTab and submits post-event report cleanly with zero axe violations', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ event: sampleEvent }), { status: 200 }))
    );

    const { container } = renderWithProviders(<OverviewTab event={sampleEvent} />);
    expect(screen.getByText('Post-Event Analytics & Comparison')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Save Post-Event Report/i }));

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('renders GuestsTab, triggers QR check-in, and passes axe-core audit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('/check-in')) {
          return new Response(JSON.stringify({ message: 'Ananya checked in successfully' }), {
            status: 200,
          });
        }
        if (init?.method === 'POST') {
          return new Response(JSON.stringify({ guest: { _id: 'g2' } }), { status: 201 });
        }
        return new Response(
          JSON.stringify({
            guests: [
              {
                _id: 'g1',
                eventId: sampleEvent._id,
                name: 'Ananya Sharma',
                email: 'ananya@example.com',
                group: 'VIP',
                rsvpStatus: 'confirmed',
                dietaryRequirements: 'Vegan',
                accessibilityRequirements: '',
                invitationId: 'TS-DEMO-01',
                checkInStatus: 'not_checked_in',
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const { container } = renderWithProviders(<GuestsTab event={sampleEvent} />);
    expect(await screen.findByText('Ananya Sharma')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/Scan or paste QR Invitation ID/i), 'TS-DEMO-01');
    await user.click(screen.getByRole('button', { name: /Verify & Check In/i }));
    expect(await screen.findByText('Ananya checked in successfully')).toBeInTheDocument();

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('renders VendorsTab, RiskAnalysisTab, ScheduleTab, ReportsTab, and AdminDashboardPage with zero axe violations', async () => {
    localStorage.setItem('threeshots_token', 'admin-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'a1',
                name: 'Admin',
                email: 'admin@threeshots.demo',
                role: 'admin',
                isDemo: true,
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/vendors')) {
          return new Response(
            JSON.stringify({
              vendors: [
                {
                  _id: 'v1',
                  eventId: sampleEvent._id,
                  name: 'Apex Hall',
                  category: 'Venues',
                  contact: { person: 'Rohan', phone: '999', email: 'r@example.com' },
                  quotedPrice: 50000,
                  currency: 'INR',
                  availability: 'available',
                  selected: true,
                  notes: 'Main hall',
                  priceSource: 'user_provided',
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/risks')) {
          return new Response(
            JSON.stringify({
              risks: [
                {
                  _id: 'r1',
                  eventId: sampleEvent._id,
                  title: 'Rain Risk',
                  category: 'Weather',
                  description: 'Afternoon showers possible',
                  probability: 3,
                  impact: 4,
                  severity: 'high',
                  affectedTasks: ['T1'],
                  mitigation: 'Book canopies',
                  contingencyAction: 'Move indoors',
                  source: 'devils_advocate',
                  isAssumption: true,
                  status: 'open',
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/weather')) {
          return new Response(
            JSON.stringify({
              isOutdoor: true,
              forecast: {
                available: false,
                provider: 'Open-Meteo',
                retrievedAt: '2026-12-09T00:00:00Z',
                eventDate: '2026-12-20',
                risks: [],
                recommendations: [],
                unavailableReason: 'Outside 16-day forecast window',
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/schedule')) {
          return new Response(
            JSON.stringify({
              schedule: {
                _id: 'sch1',
                eventId: sampleEvent._id,
                activities: [
                  {
                    id: 'S1',
                    title: 'Keynote',
                    description: 'Main stage',
                    date: '2026-12-20',
                    startTime: '10:00',
                    endTime: '11:00',
                    durationMinutes: 60,
                    assignedRole: 'Host',
                    priority: 'high',
                    dependencies: [],
                    exclusiveResources: ['Main Stage'],
                    isPreparation: false,
                  },
                ],
                conflicts: [],
                isValid: true,
                lastValidatedAt: '2026-12-09T00:00:00Z',
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/reports')) {
          return new Response(
            JSON.stringify({
              generatedAt: '2026-12-09T00:00:00Z',
              event: sampleEvent,
              tasks: [],
              schedule: { activities: [], conflicts: [], isValid: true },
              budget: {
                currency: 'INR',
                totalBudget: 100000,
                allocatedBudget: 80000,
                categories: [],
              },
              risks: [],
              vendors: [],
              guestSummary: { totalInvited: 10, confirmed: 8, checkedIn: 5 },
              agentSummary: { totalExecutions: 3, cycles: 1, executions: [] },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            stats: {
              totalUsers: 2,
              totalEvents: 1,
              activeExecutions: 0,
              completedExecutions: 3,
              failedExecutions: 0,
            },
            agentBreakdown: [
              { _id: 'mastermind', totalRuns: 1, avgDurationMs: 500, failedCount: 0 },
            ],
            eventsByStatus: [],
            recentActivity: [],
            users: [
              {
                id: 'u1',
                name: 'Demo Organizer',
                email: 'organizer@threeshots.demo',
                role: 'organizer',
                isDemo: true,
                createdAt: '2026-12-01T00:00:00Z',
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const ven = renderWithProviders(<VendorsTab event={sampleEvent} />);
    expect(await screen.findByText('Apex Hall')).toBeInTheDocument();
    expect((await axe.run(ven.container)).violations).toEqual([]);
    ven.unmount();

    const risk = renderWithProviders(<RiskAnalysisTab event={sampleEvent} />);
    expect(await screen.findByText('Rain Risk')).toBeInTheDocument();
    expect((await axe.run(risk.container)).violations).toEqual([]);
    risk.unmount();

    const sch = renderWithProviders(<ScheduleTab event={sampleEvent} />);
    expect(await screen.findByText('Keynote')).toBeInTheDocument();
    expect((await axe.run(sch.container)).violations).toEqual([]);
    sch.unmount();

    const rep = renderWithProviders(<ReportsTab event={sampleEvent} />);
    expect(await screen.findByText(/Download PDF Report/i)).toBeInTheDocument();
    expect((await axe.run(rep.container)).violations).toEqual([]);
    rep.unmount();

    const adm = renderWithProviders(<AdminDashboardPage />);
    expect(await screen.findByText('Platform Administration')).toBeInTheDocument();
    expect((await axe.run(adm.container)).violations).toEqual([]);
    adm.unmount();
  });

  it('renders AgentControlCenterTab, expands execution logs, and passes axe-core checks', async () => {
    let acceptedManualReview = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/verification/accept')) {
          acceptedManualReview = true;
          return new Response(
            JSON.stringify({
              event: { ...sampleEvent, verificationStatus: 'verified' },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/agents')) {
          return new Response(
            JSON.stringify({
              verificationStatus: 'verified',
              verificationSummary: "Verified by Devil's Advocate.",
              latestByAgent: {
                mastermind: {
                  _id: 'e1',
                  eventId: sampleEvent._id,
                  runId: 'run_1',
                  agentType: 'mastermind',
                  status: 'completed',
                  durationMs: 420,
                  cycleNumber: 1,
                  retryCount: 0,
                  input: { guestCount: 200 },
                  output: { strategySummary: 'Structured 4-phase task graph' },
                  createdAt: '2026-12-09T00:00:00Z',
                },
                workhorse: null,
                devils_advocate: null,
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            executions: [
              {
                _id: 'e1',
                eventId: sampleEvent._id,
                runId: 'run_1',
                agentType: 'mastermind',
                status: 'completed',
                durationMs: 420,
                cycleNumber: 1,
                retryCount: 0,
                input: { guestCount: 200 },
                output: { strategySummary: 'Structured 4-phase task graph' },
                createdAt: '2026-12-09T00:00:00Z',
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const manualEvent = {
      ...sampleEvent,
      verificationStatus: 'requires_manual_review' as const,
    };
    const { container } = renderWithProviders(<AgentControlCenterTab event={manualEvent} />);
    expect(await screen.findByText('Live Agent Control Center')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Accept Manual Review/i }));
    expect(acceptedManualReview).toBe(true);
    const expandBtn = await screen.findByRole('button', { name: /mastermind/i });
    await user.click(expandBtn);
    expect(await screen.findByText('Input Context')).toBeInTheDocument();
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('supports DigitalTwinTab 2D floor planning, keyboard selection, Escape modal closing, and EventWorkspacePage routing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/layout/optimize')) {
          return new Response(
            JSON.stringify({
              proposedLayout: {
                widthMeters: 40,
                depthMeters: 25,
                elements: [
                  {
                    id: 'ai-stage',
                    type: 'stage',
                    label: 'AI Main Stage',
                    x: 20,
                    y: 4,
                    width: 8,
                    depth: 4,
                  },
                  {
                    id: 'ai-seating',
                    type: 'seating',
                    label: 'AI Seating',
                    x: 20,
                    y: 14,
                    width: 22,
                    depth: 12,
                    capacity: 250,
                  },
                  {
                    id: 'ai-ent',
                    type: 'entrance',
                    label: 'Main Entrance',
                    x: 4,
                    y: 23,
                    width: 3,
                    depth: 1.5,
                  },
                  {
                    id: 'ai-exit',
                    type: 'emergency_exit',
                    label: 'Emergency Exit',
                    x: 36,
                    y: 23,
                    width: 3,
                    depth: 1.5,
                  },
                ],
              },
              rationale: 'Expanded floor footprint and seating capacity with clear aisles.',
              changes: ['Expanded venue to 40m x 25m', 'Added emergency exit and 250 seats'],
              warnings: [],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/events/')) {
          return new Response(JSON.stringify({ event: sampleEvent }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    // DigitalTwinTab 2D interactive floor plan, drag-and-drop, keyboard nudging + axe-core
    expect(clampElementPosition(999, -20, 4, 2, 30, 20, 0.5)).toEqual({ x: 28, y: 1 });
    const twin = renderWithProviders(<DigitalTwinTab event={sampleEvent} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /2D Plan/i }));
    const svgEl = screen.getByTestId('digital-twin-2d-svg');
    vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 200,
      right: 300,
      bottom: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    await user.click(screen.getByRole('button', { name: /^stage$/i }));
    expect(screen.getByLabelText(/Element label/i)).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    const stageGroup = screen.getByRole('button', { name: /^Move stage 1/i });
    fireEvent(
      stageGroup,
      Object.assign(new MouseEvent('pointerdown', { bubbles: true, clientX: 150, clientY: 100 }), {
        pointerId: 1,
      })
    );
    fireEvent(
      svgEl,
      Object.assign(new MouseEvent('pointermove', { bubbles: true, clientX: 200, clientY: 140 }), {
        pointerId: 1,
      })
    );
    fireEvent(
      svgEl,
      Object.assign(new MouseEvent('pointerup', { bubbles: true }), {
        pointerId: 1,
      })
    );
    expect(screen.getByLabelText(/^X \(m\)$/i)).toHaveValue(20);
    expect(screen.getByLabelText(/^Y \(m\)$/i)).toHaveValue(14);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Move stage 1/i }), {
      key: 'ArrowRight',
    });
    expect(screen.getByLabelText(/^X \(m\)$/i)).toHaveValue(20.5);

    await user.click(screen.getByRole('button', { name: /Optimize with AI/i }));
    expect(await screen.findByText(/AI Layout Optimization Applied/i)).toBeInTheDocument();
    expect(screen.getByText(/40m × 25m/i)).toBeInTheDocument();

    expect((await axe.run(twin.container)).violations).toEqual([]);
    twin.unmount();

    // GuestsTab Modal closes via Escape key
    const guests = renderWithProviders(<GuestsTab event={sampleEvent} />);
    await user.click(screen.getByRole('button', { name: /Add Guest/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    guests.unmount();

    // EventWorkspacePage loads event and switches tabs
    localStorage.setItem('threeshots_token', 'valid');
    const ws = renderWithProviders(
      <Routes>
        <Route path="/events/:id" element={<EventWorkspacePage />} />
      </Routes>,
      [`/events/${sampleEvent._id}`]
    );
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Overview/i }));
    expect(await screen.findByText('Operational Requirements')).toBeInTheDocument();
    ws.unmount();
  });
});
