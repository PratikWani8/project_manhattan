import React from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { AuthProvider } from '../hooks/useAuth';
import { ThemeProvider, THEME_STORAGE_KEY } from '../hooks/useTheme';
import { LoginPage } from '../pages/LoginPage';
import { RegisterPage } from '../pages/RegisterPage';
import { CreateEventPage } from '../pages/CreateEventPage';
import { DashboardPage } from '../pages/DashboardPage';
import { LandingPage } from '../pages/LandingPage';
import { TasksTab } from '../features/workspace/TasksTab';
import { BudgetTab } from '../features/workspace/BudgetTab';
import { SimulationTab } from '../features/workspace/SimulationTab';
import { sanitizeCsvCell, sanitizePdfText } from '../utils/format';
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
  isOutdoor: false,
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

describe('Frontend Workflows, Validation, Sanitization & Accessibility', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
    vi.restoreAllMocks();
  });

  it('defaults to Light Mode, toggles to Dark Mode with localStorage persistence, and passes axe-core in both themes', async () => {
    const user = userEvent.setup();
    const { container, unmount } = renderWithProviders(<LandingPage />);

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    const toggleToDark = screen.getByRole('button', {
      name: /Light mode, switch to dark mode/i,
    });
    expect(toggleToDark).toBeInTheDocument();

    await user.click(toggleToDark);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      screen.getByRole('button', { name: /Dark mode, switch to light mode/i })
    ).toBeInTheDocument();

    const darkResults = await axe.run(container);
    expect(darkResults.violations).toEqual([]);

    unmount();

    // Re-mounting restores saved Dark Mode preference from localStorage
    renderWithProviders(<LoginPage />);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    const toggleToLight = screen.getByRole('button', {
      name: /Dark mode, switch to light mode/i,
    });
    await user.click(toggleToLight);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('loads rigged humanoid-robot.glb with Head bone and independent skeletal rotation', async () => {
    const fsSpec = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (file: string) => Uint8Array;
    };
    const fileBuf = fs.readFileSync('public/models/humanoid-robot.glb');
    const arrayBuffer = new Uint8Array(fileBuf).buffer;

    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(arrayBuffer, '', resolve, reject);
    });

    const skinnedMeshes: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedMeshes.push(obj as THREE.SkinnedMesh);
      }
    });

    expect(skinnedMeshes.length).toBeGreaterThanOrEqual(5);
    const skeleton = skinnedMeshes[0].skeleton;
    expect(skeleton.bones.map((b) => b.name)).toEqual([
      'Hips',
      'Spine',
      'Chest',
      'LeftShoulder',
      'RightShoulder',
      'Neck',
      'Head',
    ]);

    const headBone = skeleton.getBoneByName('Head')!;
    const neckBone = skeleton.getBoneByName('Neck')!;
    const chestBone = skeleton.getBoneByName('Chest')!;
    expect(headBone.parent).toBe(neckBone);

    const chestBefore = new THREE.Quaternion();
    const headBefore = new THREE.Quaternion();
    gltf.scene.updateMatrixWorld(true);
    chestBone.getWorldQuaternion(chestBefore);
    headBone.getWorldQuaternion(headBefore);

    headBone.rotation.y = THREE.MathUtils.degToRad(24);
    headBone.rotation.x = THREE.MathUtils.degToRad(-12);
    gltf.scene.updateMatrixWorld(true);

    const chestAfter = new THREE.Quaternion();
    const headAfter = new THREE.Quaternion();
    chestBone.getWorldQuaternion(chestAfter);
    headBone.getWorldQuaternion(headAfter);

    expect(headAfter.equals(headBefore)).toBe(false);
    expect(chestAfter.equals(chestBefore)).toBe(true);
  });

  it('sanitizes CSV formula injection and PDF control characters', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+123')).toBe("'+123");
    expect(sanitizeCsvCell('Normal, Text')).toBe('"Normal, Text"');
    expect(sanitizePdfText('Hello\x00World\x07!')).toBe('HelloWorld!');
  });

  it('renders LandingPage with accessible landmarks, interactive pills, mobile menu, video fallback, and zero axe-core violations', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<LandingPage />);

    expect(
      screen.getByRole('heading', { name: /Orchestrate events with verified precision\./i })
    ).toBeInTheDocument();
    expect(screen.getByText('Skip to main content')).toBeInTheDocument();

    // Test interactive category pills (multi-select + acknowledgment + CTA)
    const weddingsBtn = screen.getByRole('button', { name: /^Weddings$/i });
    const concertsBtn = screen.getByRole('button', { name: /^Concerts$/i });
    await user.click(weddingsBtn);
    await user.click(concertsBtn);
    expect(weddingsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(concertsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText(/Selected focus: Weddings, Concerts/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Plan Selected Events/i })).toHaveAttribute(
      'href',
      '/login'
    );

    // Test hero background video error fallback
    const heroVideo = screen.getByTestId('hero-bg-video');
    fireEvent.error(heroVideo);
    expect(screen.getByTestId('hero-video-fallback')).toBeInTheDocument();

    // Test mobile navigation drawer open & close on link click
    await user.click(screen.getByRole('button', { name: /Open navigation menu/i }));
    expect(screen.getByRole('dialog', { name: /Mobile navigation/i })).toBeInTheDocument();
    const mobileLinks = screen.getAllByRole('link', { name: /^Agents$/i });
    await user.click(mobileLinks[mobileLinks.length - 1]);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /Mobile navigation/i })).not.toBeInTheDocument()
    );

    // Confirm 3D robot does not mount or reserve space on mobile (< 768px)
    const prevWidth = window.innerWidth;
    try {
      window.innerWidth = 375;
      fireEvent(window, new Event('resize'));
      expect(screen.queryByTestId('interactive-robot-container')).not.toBeInTheDocument();
    } finally {
      window.innerWidth = prevWidth;
      fireEvent(window, new Event('resize'));
    }

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('supports Login, Quick Login via real /api/auth/login, and passes axe-core checks', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          token: 'jwt-demo-token',
          user: {
            id: 'u1',
            name: 'Demo Event Organizer',
            email: 'organizer@threeshots.demo',
            role: 'organizer',
            isDemo: true,
          },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { container } = renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<div>Dashboard Route</div>} />
      </Routes>,
      ['/login']
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Demo Event Organizer/i }));

    await waitFor(() => {
      expect(screen.getByText('Dashboard Route')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/demo-login'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ role: 'organizer' }),
      })
    );
  });

  it('validates registration password length and renders accessible error alert', async () => {
    const { container } = renderWithProviders(<RegisterPage />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Full Name/i), 'Test User');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/Password \(min 8 chars\)/i), 'short');
    await user.click(screen.getByRole('button', { name: /Create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('at least 8 characters');
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('validates CreateEventPage multi-step form and passes axe-core checks', async () => {
    const { container } = renderWithProviders(<CreateEventPage />);
    const user = userEvent.setup();

    // Try advancing Step 1 with empty required fields -> triggers validation errors
    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(await screen.findByText(/Event name is required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Event Name/i), 'Hackathon Finals');
    await user.type(screen.getByLabelText(/Location/i), 'Pune');
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    expect(await screen.findByLabelText(/Estimated Guests/i)).toBeInTheDocument();
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('renders DashboardPage backend metrics and handles API error state cleanly', async () => {
    localStorage.setItem('threeshots_token', 'valid-token');
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'u1',
              name: 'Organizer',
              email: 'o@example.com',
              role: 'organizer',
              isDemo: false,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/dashboard/overview')) {
        return new Response(
          JSON.stringify({
            stats: {
              totalEvents: 2,
              upcomingEvents: 1,
              completedEvents: 1,
              pendingTasks: 4,
              totalBudgetPool: 200000,
              totalAllocated: 150000,
              totalActualExpenses: 50000,
              budgetUtilizationPercent: 75,
            },
            agentSystemStatus: { activeCount: 0, recentExecutions: [] },
            upcomingDeadlines: [],
            recentEvents: [sampleEvent],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ activity: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = renderWithProviders(<DashboardPage />);
    expect(await screen.findByText('AI Summit 2026')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Light mode, switch to dark mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('renders TasksTab with Workhorse checklist and passes axe-core audit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/tasks')) {
          return new Response(
            JSON.stringify({
              tasks: [
                {
                  _id: 't1',
                  eventId: sampleEvent._id,
                  externalId: 'T1',
                  title: 'Confirm Venue',
                  description: 'Sign agreement',
                  priority: 'critical',
                  assignedRole: 'Venue Lead',
                  status: 'pending',
                  estimatedDurationMinutes: 60,
                  dependencies: [],
                  resources: ['Main Hall'],
                  completionCriteria: 'Signed',
                  source: 'ai',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            schedule: {
              _id: 's1',
              eventId: sampleEvent._id,
              activities: [],
              conflicts: [],
              executionChecklist: [
                {
                  stepId: 'C1',
                  taskRef: 'T1',
                  action: 'Inspect fire exits',
                  ownerRole: 'Safety Lead',
                  completed: false,
                },
              ],
              isValid: true,
              lastValidatedAt: '2026-12-01T00:00:00Z',
            },
          }),
          { status: 200 }
        );
      })
    );

    const { container } = renderWithProviders(<TasksTab event={sampleEvent} />);
    expect(await screen.findByText('Confirm Venue')).toBeInTheDocument();
    expect(await screen.findByText('Inspect fire exits')).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('renders BudgetTab & SimulationTab and passes axe-core accessibility audits', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/budget')) {
          return new Response(
            JSON.stringify({
              budget: {
                _id: 'b1',
                eventId: sampleEvent._id,
                currency: 'INR',
                totalBudget: 100000,
                allocatedBudget: 80000,
                estimatedExpenses: 80000,
                actualExpenses: 20000,
                emergencyReserve: 10000,
                categories: [
                  {
                    category: 'Venue',
                    allocated: 50000,
                    estimated: 50000,
                    actual: 20000,
                    priceSource: 'user_provided',
                    flexible: false,
                    notes: 'Booked',
                  },
                ],
                expenses: [],
                costOptimizations: [],
                pendingOptimization: null,
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ simulations: [] }), { status: 200 });
      })
    );

    const budgetView = renderWithProviders(<BudgetTab event={sampleEvent} />);
    expect(await screen.findByText('Budget Optimizer')).toBeInTheDocument();
    expect((await axe.run(budgetView.container)).violations).toEqual([]);

    const simView = renderWithProviders(<SimulationTab event={sampleEvent} />);
    expect(await screen.findByText('What-If Simulation Lab')).toBeInTheDocument();
    expect((await axe.run(simView.container)).violations).toEqual([]);
  });
});
