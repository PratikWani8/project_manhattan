import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Box,
  BrainCircuit,
  CalendarClock,
  Check,
  CheckCircle2,
  FileText,
  GitBranch,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { usePageMeta } from '../hooks/usePageMeta';
import { BrandLogo } from '../components/ui/BrandLogo';
import { GhostFibers } from '../components/GhostFibers';
import { DitherVeil } from '../components/DitherVeil';
import type { CursorTarget } from '../components/InteractiveRobot';

const InteractiveRobot = lazy(() =>
  import('../components/InteractiveRobot').then((m) => ({ default: m.InteractiveRobot }))
);

const HERO_HEADLINE = 'Orchestrate events with verified precision.';

const NAV_LINKS = [
  { label: 'Event Types', href: '#event-types' },
  { label: 'Agents', href: '#agents' },
  { label: 'Orchestration', href: '#orchestration' },
  { label: 'Capabilities', href: '#capabilities' },
] as const;

const EVENT_CATEGORIES = [
  'Weddings',
  'Birthdays',
  'Corporate Events',
  'College Events',
  'Concerts',
  'Workshops',
  'Conferences',
  'Other',
] as const;

export function LandingPage() {
  usePageMeta({
    title: 'ThreeShots - Three Agents. One Perfectly Planned Event.',
    description:
      "ThreeShots coordinates Mastermind, Workhorse, and Devil's Advocate to decompose tasks, allocate 11-category budgets, build conflict-free schedules, and verify every constraint.",
    canonicalPath: '/',
  });
  const { user } = useAuth();
  const prefersReducedMotion = useReducedMotion();

  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Render full headline immediately for optimal LCP while preserving cursor animation
  const [typedLength, setTypedLength] = useState(HERO_HEADLINE.length);
  const isTyping = typedLength < HERO_HEADLINE.length;

  // Defer 3D WebGL robot mount until after initial paint/idle on desktop to protect FCP/LCP/TBT
  const [robotReady, setRobotReady] = useState(false);

  // Background video, 3D head tracking & mouse-scrub state
  const heroRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastMouseXRef = useRef<number | null>(null);
  const cursorTargetRef = useRef<CursorTarget>({ x: 0, y: 0, active: false });
  const [videoFailed, setVideoFailed] = useState(false);
  const [isDesktopHero, setIsDesktopHero] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );
  const [isDesktopScrub, setIsDesktopScrub] = useState(false);
  const [scrubProgress, setScrubProgress] = useState(0);

  // Interactive event category pill state (frontend-only preview selection)
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setTypedLength(HERO_HEADLINE.length);
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const activate = () => {
      if (!cancelled) setRobotReady(true);
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(activate, { timeout: 900 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(activate, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const evaluatePointerMode = () => {
      const finePointer =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
      const desktopWidth = window.innerWidth >= 1024;
      setIsDesktopHero(desktopWidth);
      setIsDesktopScrub(Boolean(finePointer && desktopWidth && !prefersReducedMotion));
    };

    evaluatePointerMode();
    window.addEventListener('resize', evaluatePointerMode);
    return () => window.removeEventListener('resize', evaluatePointerMode);
  }, [prefersReducedMotion]);

  // Keep mobile playback looping cleanly; pause autoplay when desktop mouse scrubbing is active
  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoFailed) return;

    if (isDesktopScrub || prefersReducedMotion) {
      video.pause();
    } else {
      const playPromise = video.play?.();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Ignore browser autoplay rejection gracefully; fallback visual remains intact
        });
      }
    }
  }, [isDesktopScrub, prefersReducedMotion, videoFailed]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const handleHeroMouseMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const container = heroRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      if (isDesktopHero && rect.width > 0 && rect.height > 0) {
        const normX = Math.min(1, Math.max(-1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
        const normY = Math.min(1, Math.max(-1, 1 - ((e.clientY - rect.top) / rect.height) * 2));
        cursorTargetRef.current.x = normX;
        cursorTargetRef.current.y = normY;
        cursorTargetRef.current.active = true;
      }

      if (!isDesktopScrub || videoFailed) return;
      const video = videoRef.current;
      if (!video) return;

      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;

      if (lastMouseXRef.current === null) {
        lastMouseXRef.current = e.clientX;
        return;
      }

      const deltaX = e.clientX - lastMouseXRef.current;
      lastMouseXRef.current = e.clientX;

      const width = Math.max(rect.width, 1);
      const timeDelta = (deltaX / width) * duration * 1.25;
      const clampedTime = Math.min(duration, Math.max(0, video.currentTime + timeDelta));

      video.currentTime = clampedTime;
      setScrubProgress(clampedTime / duration);
    },
    [isDesktopHero, isDesktopScrub, videoFailed]
  );

  const handleHeroMouseLeave = useCallback(() => {
    lastMouseXRef.current = null;
    cursorTargetRef.current.active = false;
  }, []);

  const toggleCategory = (category: string) => {
    setSelectedCategories((prev) =>
      prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category]
    );
  };

  const entryRoute = user ? '/events/new' : '/login';
  const navSurfaceClass =
    scrolled || mobileMenuOpen
      ? 'border-b border-border bg-canvas/85 backdrop-blur-md'
      : 'border-b border-transparent bg-transparent';

  return (
    <div className="dark relative min-h-screen overflow-x-hidden bg-canvas text-primaryText">
      {/* Landing-Page-Only GhostFibers Background */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        <GhostFibers
          glowColor="#8b5cf6"
          layers={3}
          twist={1.2}
          threads={72}
          fiberStyle="dots"
          depthOfField={0.85}
          hoverEffect="focus"
          intro={true}
          mouseInteraction={true}
          lightMode={false}
          paused={Boolean(prefersReducedMotion)}
        />
      </div>

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-accentFg"
      >
        Skip to main content
      </a>

      {/* Fixed Minimalist Navigation Bar */}
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-colors duration-200 ${navSurfaceClass}`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            <Link to="/" className="flex items-center" onClick={() => setMobileMenuOpen(false)}>
              <BrandLogo />
            </Link>
          </motion.div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-8 md:flex">
            {NAV_LINKS.map((item, idx) => (
              <motion.a
                key={item.href}
                href={item.href}
                initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: prefersReducedMotion ? 0 : 0.05 * (idx + 1) }}
                className="text-xs font-medium tracking-wide text-primaryText/75 transition-opacity hover:text-primaryText hover:opacity-100"
              >
                {item.label}
              </motion.a>
            ))}
          </nav>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: prefersReducedMotion ? 0 : 0.2 }}
            className="flex items-center gap-2.5"
          >
            {user ? (
              <Link
                to="/dashboard"
                className="hidden items-center gap-1.5 rounded border border-accent/40 bg-accent/10 px-3.5 py-1.5 text-xs font-medium text-accentText transition-colors hover:bg-accent/20 md:inline-flex"
              >
                Open Console
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/login"
                className="hidden items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover md:inline-flex"
              >
                Get Started
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}

            {/* Mobile Hamburger-to-X Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-9 w-9 flex-col items-center justify-center gap-1.5 rounded border border-border bg-card/80 text-primaryText md:hidden"
            >
              <motion.span
                animate={mobileMenuOpen ? { rotate: 45, y: 5 } : { rotate: 0, y: 0 }}
                transition={{ duration: 0.2 }}
                className="block h-0.5 w-4 origin-center bg-current"
              />
              <motion.span
                animate={mobileMenuOpen ? { opacity: 0 } : { opacity: 1 }}
                transition={{ duration: 0.15 }}
                className="block h-0.5 w-4 bg-current"
              />
              <motion.span
                animate={mobileMenuOpen ? { rotate: -45, y: -5 } : { rotate: 0, y: 0 }}
                transition={{ duration: 0.2 }}
                className="block h-0.5 w-4 origin-center bg-current"
              />
            </button>
          </motion.div>
        </div>
      </header>

      {/* Full-Screen Mobile Navigation Overlay */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="fixed inset-0 z-30 flex flex-col justify-between bg-canvas/95 px-6 pb-10 pt-24 backdrop-blur-md md:hidden"
          >
            <nav aria-label="Mobile sections" className="flex flex-col space-y-5">
              {NAV_LINKS.map((item, idx) => (
                <motion.a
                  key={item.href}
                  href={item.href}
                  initial={prefersReducedMotion ? false : { opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: prefersReducedMotion ? 0 : 0.04 * idx }}
                  onClick={() => setMobileMenuOpen(false)}
                  className="border-b border-border pb-4 text-2xl font-medium tracking-tight text-primaryText"
                >
                  {item.label}
                </motion.a>
              ))}
            </nav>

            <div className="space-y-3">
              <Link
                to={user ? '/dashboard' : '/login'}
                onClick={() => setMobileMenuOpen(false)}
                className="flex w-full items-center justify-center gap-2 rounded bg-accent px-4 py-3 text-sm font-semibold text-accentFg"
              >
                {user ? 'Open Console' : 'Get Started'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main id="main-content" className="relative z-10">
        {/* Full-Screen Cinematic Hero Section */}
        <section
          ref={heroRef}
          onMouseMove={handleHeroMouseMove}
          onMouseLeave={handleHeroMouseLeave}
          className="relative flex min-h-screen items-center border-b border-border px-4 pb-20 pt-28 sm:px-6"
        >
          {/* Ambient Video Layer + Fallback */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {!videoFailed ? (
              <video
                ref={videoRef}
                data-testid="hero-bg-video"
                src="/hero-bg.webm"
                muted
                playsInline
                autoPlay={!isDesktopScrub && !prefersReducedMotion}
                loop={!isDesktopScrub}
                preload="none"
                onError={() => setVideoFailed(true)}
                className="h-full w-full object-cover opacity-55 dark:opacity-80"
              />
            ) : (
              <div
                data-testid="hero-video-fallback"
                className="h-full w-full bg-[radial-gradient(circle_at_70%_35%,rgba(138,164,255,0.18),transparent_55%)]"
              />
            )}

            {/* Readability Scrim across Light & Dark Themes */}
            <div className="absolute inset-0 bg-gradient-to-b from-canvas/55 via-canvas/35 to-canvas/85 dark:from-[#08090B]/45 dark:via-[#08090B]/25 dark:to-[#08090B]/75" />
          </div>

          <div className="relative z-10 mx-auto w-full max-w-6xl">
            <div className="grid items-center gap-10 lg:grid-cols-12">
              {/* Left Column: Headline, Copy & CTAs */}
              <div className="lg:col-span-7">
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4 }}
                  className="mb-7 inline-flex items-center gap-2 rounded border border-border bg-card/85 px-3 py-1 text-[11px] font-medium text-secondaryText shadow-card"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  Three Agents. One Perfectly Planned Event.
                </motion.div>

                <h1
                  aria-label={HERO_HEADLINE}
                  className="max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-primaryText sm:text-5xl lg:text-6xl xl:text-7xl"
                >
                  <span aria-hidden="true">{HERO_HEADLINE.slice(0, typedLength)}</span>
                  <motion.span
                    aria-hidden="true"
                    animate={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : isTyping
                          ? { opacity: [1, 0, 1] }
                          : { opacity: [1, 0, 1, 0] }
                    }
                    transition={{
                      duration: 0.85,
                      repeat: isTyping ? Infinity : 2,
                      ease: 'linear',
                    }}
                    className="ml-1 inline-block h-[0.85em] w-[3px] translate-y-[0.06em] bg-accent align-baseline"
                  />
                </h1>

                <motion.p
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: prefersReducedMotion ? 0 : 0.25 }}
                  className="mt-6 max-w-xl text-base leading-relaxed text-secondaryText sm:text-lg"
                >
                  ThreeShots coordinates Mastermind, Workhorse, and Devil&apos;s Advocate to
                  decompose tasks, allocate 11-category budgets, build conflict-free schedules, and
                  audit every constraint before execution.
                </motion.p>

                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: prefersReducedMotion ? 0 : 0.38 }}
                  className="mt-9 flex flex-wrap items-center gap-3.5"
                >
                  <Link
                    to={entryRoute}
                    className="inline-flex items-center gap-2 rounded bg-accent px-5 py-3 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover sm:text-sm"
                  >
                    Start Planning
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <a
                    href="#event-types"
                    className="inline-flex items-center gap-2 rounded border border-border bg-card/85 px-5 py-3 text-xs font-medium text-primaryText shadow-card transition-colors hover:bg-surface sm:text-sm"
                  >
                    Select Event Types
                  </a>
                </motion.div>
              </div>

              {/* Right Column: Interactive 3D Humanoid Robot (Desktop >= 1024px Only, deferred post-paint) */}
              {isDesktopHero && (
                <div className="hidden min-h-[420px] lg:col-span-5 lg:block xl:min-h-[480px]">
                  {robotReady && (
                    <Suspense fallback={null}>
                      <InteractiveRobot
                        cursorRef={cursorTargetRef}
                        reducedMotion={Boolean(prefersReducedMotion)}
                      />
                    </Suspense>
                  )}
                </div>
              )}
            </div>

            {/* Minimalist Three-Agent Editorial Strip */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: prefersReducedMotion ? 0 : 0.48 }}
              className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-md border border-border bg-border shadow-card sm:grid-cols-3"
            >
              <div className="bg-card/90 p-5">
                <div className="font-mono text-[11px] uppercase tracking-wider text-accentText">
                  01 / Mastermind
                </div>
                <div className="mt-1.5 text-sm font-medium text-primaryText">
                  Strategic Task Graph
                </div>
                <div className="mt-1 text-xs text-secondaryText">
                  Dependency-aware milestones, role ownership, and deadline sequencing.
                </div>
              </div>
              <div className="bg-card/90 p-5">
                <div className="font-mono text-[11px] uppercase tracking-wider text-success">
                  02 / Workhorse
                </div>
                <div className="mt-1.5 text-sm font-medium text-primaryText">
                  Schedule &amp; Budget Execution
                </div>
                <div className="mt-1 text-xs text-secondaryText">
                  Conflict-free timetables, checklists, and ceiling-capped cost splits.
                </div>
              </div>
              <div className="bg-card/90 p-5">
                <div className="font-mono text-[11px] uppercase tracking-wider text-warning">
                  03 / Devil&apos;s Advocate
                </div>
                <div className="mt-1.5 text-sm font-medium text-primaryText">
                  Independent Adversarial Audit
                </div>
                <div className="mt-1 text-xs text-secondaryText">
                  Catches overlaps, shortfalls, and risks across up to 3 correction cycles.
                </div>
              </div>
            </motion.div>
          </div>

          {isDesktopScrub && !videoFailed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-border/40"
            >
              <div
                className="h-full bg-accent transition-[width] duration-75"
                style={{ width: `${Math.round(scrubProgress * 100)}%` }}
              />
            </div>
          )}
        </section>

        {/* Interactive Event-Category Selection Section (Mainframe-inspired pills) */}
        <section id="event-types" className="border-b border-border px-4 py-24 sm:px-6">
          <div className="mx-auto max-w-6xl">
            <div className="grid items-center gap-10 lg:grid-cols-12">
              <motion.div
                className="lg:col-span-7"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.4 }}
              >
                <div className="font-mono text-xs uppercase tracking-wider text-accentText">
                  Interactive Scope Preview
                </div>
                <h2 className="mt-2.5 text-3xl font-semibold tracking-tight text-primaryText sm:text-4xl">
                  What kind of event are you orchestrating?
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-secondaryText">
                  Select one or more event categories below to preview your planning workflow before
                  entering the workspace.
                </p>

                <div
                  role="group"
                  aria-label="Event category selection"
                  className="mt-8 flex flex-wrap gap-2.5"
                >
                  {EVENT_CATEGORIES.map((category) => {
                    const isSelected = selectedCategories.includes(category);
                    return (
                      <motion.button
                        key={category}
                        type="button"
                        layout={!prefersReducedMotion}
                        whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                        aria-pressed={isSelected}
                        onClick={() => toggleCategory(category)}
                        className={`inline-flex items-center gap-2 rounded-md border px-4 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
                          isSelected
                            ? 'border-accent bg-accent text-accentFg'
                            : 'border-border bg-card text-secondaryText hover:border-borderHover hover:text-primaryText'
                        }`}
                      >
                        <AnimatePresence initial={false}>
                          {isSelected && (
                            <motion.span
                              key="check"
                              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.6 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.6 }}
                              transition={{ duration: 0.15 }}
                              className="inline-flex items-center"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                        <span>{category}</span>
                      </motion.button>
                    );
                  })}
                </div>

                <div className="mt-7 min-h-[3.5rem]" aria-live="polite" role="status">
                  <AnimatePresence mode="wait">
                    {selectedCategories.length > 0 ? (
                      <motion.div
                        key={selectedCategories.join(',')}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="flex flex-col justify-between gap-4 rounded-md border border-border bg-card p-5 shadow-card sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="text-sm font-medium text-primaryText">
                            Selected focus: {selectedCategories.join(', ')}
                          </div>
                          <p className="mt-1 text-xs text-secondaryText">
                            Ready to generate task dependencies, budget allocations, floor layouts,
                            and risk audits for {selectedCategories.length}{' '}
                            {selectedCategories.length === 1 ? 'category' : 'categories'}.
                          </p>
                        </div>
                        <Link
                          to={entryRoute}
                          state={{ selectedCategories }}
                          className="inline-flex shrink-0 items-center gap-2 rounded bg-accent px-4 py-2.5 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover"
                        >
                          Plan Selected Events
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </motion.div>
                    ) : (
                      <motion.p
                        key="empty-hint"
                        initial={prefersReducedMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                        className="text-xs text-mutedText"
                      >
                        Choose any combination of event categories to tailor your planning entry
                        point.
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>

              <motion.div
                className="hidden lg:col-span-5 lg:block"
                aria-hidden="true"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.45, delay: 0.05 }}
              >
                <div className="relative h-[440px] w-full overflow-hidden">
                  <DitherVeil
                    src="https://images.unsplash.com/photo-1737071371043-761e02b1ef95?q=80&w=1400&auto=format&fit=crop"
                    pattern="floyd"
                    pixelSize={2}
                    inkColor="#120f17"
                    paperColor="#c2abd8"
                    transparent
                    revealRadius={200}
                    softness={0.6}
                    linger={1}
                  />
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Specialized Agents */}
        <section id="agents" className="cv-auto border-b border-border px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-5xl">
            <div className="max-w-xl">
              <div className="font-mono text-xs uppercase tracking-wider text-accentText">
                Specialized Agents
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                Built around separation of duties
              </h2>
              <p className="mt-2.5 text-sm text-secondaryText">
                Instead of a single prompt guessing an unchecked itinerary, ThreeShots enforces
                adversarial verification across three specialized roles.
              </p>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                {
                  icon: BrainCircuit,
                  code: 'AGENT 01',
                  name: 'Mastermind',
                  role: 'Strategic Planner',
                  tone: 'text-accentText',
                  iconTone: 'text-accent',
                  desc: 'Decomposes event requirements into a cycle-checked task DAG with clear roles, resource dependencies, completion criteria, and gap detection.',
                },
                {
                  icon: Wrench,
                  code: 'AGENT 02',
                  name: 'Workhorse',
                  role: 'Execution Specialist',
                  tone: 'text-success',
                  iconTone: 'text-success',
                  desc: 'Transforms strategy into timed schedules, preparation timelines, actionable checklists, and 11-category budgets strictly capped by your ceiling.',
                },
                {
                  icon: ShieldAlert,
                  code: 'AGENT 03',
                  name: "Devil's Advocate",
                  role: 'Independent Auditor',
                  tone: 'text-warning',
                  iconTone: 'text-warning',
                  desc: 'Combines deterministic math checks with adversarial review to detect resource overlaps, budget overruns, and safety risks before sign-off.',
                },
              ].map((agent, idx) => {
                const Icon = agent.icon;
                return (
                  <motion.div
                    key={agent.name}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.35, delay: prefersReducedMotion ? 0 : idx * 0.06 }}
                    className="rounded-md border border-border bg-card p-6 shadow-card"
                  >
                    <div className="flex items-center justify-between">
                      <Icon className={`h-5 w-5 ${agent.iconTone}`} aria-hidden="true" />
                      <span className="font-mono text-[11px] text-mutedText">{agent.code}</span>
                    </div>
                    <h3 className="mt-4 text-base font-semibold">{agent.name}</h3>
                    <p className={`mt-1 text-xs font-medium ${agent.tone}`}>{agent.role}</p>
                    <p className="mt-3 text-xs leading-relaxed text-secondaryText">{agent.desc}</p>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Orchestration Architecture */}
        <section id="orchestration" className="cv-auto border-b border-border px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-5xl">
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <div className="font-mono text-xs uppercase tracking-wider text-accentText">
                  Orchestration Engine
                </div>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                  Bounded correction cycles with deterministic guarantees
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-secondaryText">
                  LLM output alone cannot be trusted with budget arithmetic or exclusive-resource
                  timetables. ThreeShots validates task graphs, totals, and slot conflicts
                  server-side before verification.
                </p>
                <ul className="mt-6 space-y-3 text-xs text-secondaryText">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                    <span>Structured JSON contracts validated via Zod at every agent handoff</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>
                      Up to 3 automatic correction cycles routing failed sections back to Workhorse
                      or Mastermind
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <ShieldAlert
                      className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      Plans exceeding the retry limit are explicitly marked for manual review—never
                      falsely verified
                    </span>
                  </li>
                </ul>
              </div>

              <div className="rounded-md border border-border bg-card p-5 font-mono text-xs shadow-card">
                <div className="mb-3 flex items-center justify-between border-b border-border pb-2 text-mutedText">
                  <span>ORCHESTRATION TRACE</span>
                  <span>MAX_CYCLES = 3</span>
                </div>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between rounded border border-border bg-surface px-3 py-2.5">
                    <span className="text-accentText">1. Mastermind → Task DAG</span>
                    <span className="text-success">CYCLE CHECK OK</span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-border bg-surface px-3 py-2.5">
                    <span className="text-success">2. Workhorse → Schedule &amp; Budget</span>
                    <span className="text-secondaryText">BOUNDED</span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-border bg-surface px-3 py-2.5">
                    <span className="text-primaryText">3. Deterministic Audit</span>
                    <span className="text-warning">RESOURCE + SUM CHECK</span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-border bg-surface px-3 py-2.5">
                    <span className="text-warning">4. Devil&apos;s Advocate</span>
                    <span className="text-success">VERIFIED / RETURN</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Platform Capabilities */}
        <section id="capabilities" className="cv-auto border-b border-border px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-5xl">
            <div className="max-w-xl">
              <div className="font-mono text-xs uppercase tracking-wider text-accentText">
                Platform Capabilities
              </div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                End-to-end event operations
              </h2>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: CalendarClock,
                  title: 'Intelligent Scheduling',
                  desc: 'FullCalendar timeline with deterministic exclusive-resource overlap detection and instant revalidation.',
                },
                {
                  icon: Wallet,
                  title: 'Dynamic Budget Optimizer',
                  desc: '11-category allocation tracking, expense logging, and approval-gated rebalancing when budgets tighten.',
                },
                {
                  icon: GitBranch,
                  title: 'What-If Simulation Lab',
                  desc: 'Test guest surges or budget cuts in isolated scenarios and apply approved changes safely.',
                },
                {
                  icon: Box,
                  title: '3D & 2D Venue Digital Twin',
                  desc: 'Interactive floor planning with drag-and-drop placement, spatial capacity checks, and AI layout optimization.',
                },
                {
                  icon: QrCode,
                  title: 'Guest QR Check-In',
                  desc: 'Unique QR invitations, dietary & accessibility tracking, and duplicate check-in prevention.',
                },
                {
                  icon: FileText,
                  title: 'Verified Reports & Weather',
                  desc: 'Real-time Open-Meteo outdoor risk checks, jsPDF verification dossiers, and CSV financial exports.',
                },
              ].map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="rounded-md border border-border bg-card p-5 shadow-card"
                  >
                    <Icon className="h-4 w-4 text-accent" aria-hidden="true" />
                    <h3 className="mt-3 text-sm font-semibold">{cap.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-secondaryText">{cap.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final Call to Action */}
        <section className="px-4 py-24 sm:px-6">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-4xl">
              Ready to plan with verified precision?
            </h2>
            <p className="mt-3 text-sm text-secondaryText">
              Launch ThreeShots with a demonstration organizer or admin account, or create your own
              workspace in seconds.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                to={user ? '/dashboard' : '/login'}
                className="inline-flex items-center gap-2 rounded bg-accent px-5 py-2.5 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover"
              >
                Launch ThreeShots
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                to="/register"
                className="rounded border border-border bg-card px-5 py-2.5 text-xs font-medium text-primaryText shadow-card transition-colors hover:bg-surface"
              >
                Create Account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-4 py-8 sm:px-6">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 text-xs text-mutedText sm:flex-row">
          <div className="flex items-center gap-2">
            <BrandLogo size="sm" textClassName="text-xs font-medium text-secondaryText" />
            <span> Three Agents. One Perfectly Planned Event.</span>
          </div>
          <div>AI Multi-Agent Event Intelligence &amp; Management Platform</div>
        </div>
      </footer>
    </div>
  );
}
