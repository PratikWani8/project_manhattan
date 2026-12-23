import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { AuthProvider } from '../hooks/useAuth';
import { ThemeProvider } from '../hooks/useTheme';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ErrorPage } from '../pages/ErrorPage';
import { EventWorkspacePage } from '../pages/EventWorkspacePage';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';
import { ApiError, classifyErrorKind } from '../services/api';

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

function CrashComponent(): React.ReactElement {
  throw new Error('Simulated render crash');
}

describe('Custom Error Pages, Classification & ErrorBoundary', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('classifies API and network errors accurately', () => {
    expect(classifyErrorKind(new ApiError('Offline', 0, undefined, true))).toBe('network_error');
    expect(classifyErrorKind(new TypeError('Failed to fetch'))).toBe('network_error');
    expect(classifyErrorKind(new ApiError('Unauthorized', 401))).toBe('unauthorized');
    expect(classifyErrorKind(new ApiError('Forbidden', 403))).toBe('forbidden');
    expect(classifyErrorKind(new ApiError('Bad ID', 400))).toBe('not_found');
    expect(classifyErrorKind(new ApiError('Missing', 404))).toBe('not_found');
    expect(classifyErrorKind(new ApiError('Unavailable', 503))).toBe('service_unavailable');
    expect(classifyErrorKind(new ApiError('Boom', 500))).toBe('server_error');
  });

  it('renders 404, 500, 403, 401, 503, and network error pages with zero axe violations', async () => {
    const kinds = [
      { kind: 'not_found', heading: /Off the floor plan/i },
      { kind: 'server_error', heading: /Something broke on our end/i },
      { kind: 'forbidden', heading: /Restricted workspace clearance/i },
      { kind: 'unauthorized', heading: /Your session needs a fresh sign-in/i },
      { kind: 'service_unavailable', heading: /Control plane temporarily offline/i },
      { kind: 'network_error', heading: /Unable to reach ThreeShots/i },
    ] as const;

    for (const item of kinds) {
      const { container, unmount } = renderWithProviders(<ErrorPage kind={item.kind} />);
      expect(await screen.findByRole('heading', { name: item.heading })).toBeInTheDocument();
      expect((await axe.run(container)).violations).toEqual([]);
      unmount();
    }
  });

  it('shows event-specific 404 message for invalid/deleted event URLs and supports retry on network failure', async () => {
    localStorage.setItem('threeshots_token', 'valid-token');
    let failNetwork = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u1', name: 'Org', email: 'o@example.com', role: 'organizer', isDemo: false },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/events/bad-id')) {
        return new Response(JSON.stringify({ error: 'Invalid event ID format' }), { status: 400 });
      }
      if (url.includes('/api/dashboard/overview')) {
        if (failNetwork) {
          throw new TypeError('Failed to fetch');
        }
        return new Response(
          JSON.stringify({
            stats: {
              totalEvents: 0,
              upcomingEvents: 0,
              completedEvents: 0,
              pendingTasks: 0,
              totalBudgetPool: 0,
              totalAllocated: 0,
              totalActualExpenses: 0,
              budgetUtilizationPercent: 0,
            },
            agentSystemStatus: { activeCount: 0, recentExecutions: [] },
            upcomingDeadlines: [],
            recentEvents: [],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ activity: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Invalid event ID -> event-specific 404
    const ws = renderWithProviders(
      <Routes>
        <Route path="/events/:id" element={<EventWorkspacePage />} />
      </Routes>,
      ['/events/bad-id']
    );
    expect(await screen.findByText('Event workspace not found')).toBeInTheDocument();
    ws.unmount();

    // Network failure -> Connection Lost + Retry Connection recovers
    renderWithProviders(<DashboardPage />, ['/dashboard']);
    expect(await screen.findByText('Unable to reach ThreeShots')).toBeInTheDocument();
    failNetwork = false;
    await userEvent.click(screen.getByRole('button', { name: /Retry Connection/i }));
    await waitFor(() => {
      expect(screen.getByText(/Welcome back/i)).toBeInTheDocument();
    });
  });

  it('renders 403 for non-admin on admin route and preserves intended destination after login', async () => {
    localStorage.setItem('threeshots_token', 'valid-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: { id: 'u1', name: 'Org', email: 'o@example.com', role: 'organizer', isDemo: false },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/auth/login')) {
          return new Response(
            JSON.stringify({
              token: 'new-token',
              user: { id: 'u1', name: 'Org', email: 'o@example.com', role: 'organizer', isDemo: false },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const forbiddenView = renderWithProviders(
      <Routes>
        <Route
          path="/admin"
          element={
            <ProtectedRoute requireRole="admin">
              <div>Admin Secret</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      ['/admin']
    );
    expect(await screen.findByText('Restricted workspace clearance')).toBeInTheDocument();
    forbiddenView.unmount();

    // Unauthenticated redirect preserves destination through LoginPage
    localStorage.clear();
    renderWithProviders(
      <Routes>
        <Route
          path="/events/123"
          element={
            <ProtectedRoute>
              <div>Event 123 Destination</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      ['/events/123']
    );
    const emailInput = await screen.findByLabelText(/Email/i);
    await userEvent.type(emailInput, 'o@example.com');
    await userEvent.type(screen.getByLabelText('Password', { selector: 'input' }), 'password123');
    await userEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));
    expect(await screen.findByText('Event 123 Destination')).toBeInTheDocument();
  });

  it('isolates rendering crashes inside ErrorBoundary without crashing outer layout', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithProviders(
      <div>
        <header>Outer Shell Intact</header>
        <ErrorBoundary compact>
          <CrashComponent />
        </ErrorBoundary>
      </div>
    );
    expect(screen.getByText('Outer Shell Intact')).toBeInTheDocument();
    expect(screen.getByText('Workspace view encountered a render error')).toBeInTheDocument();
  });
});
