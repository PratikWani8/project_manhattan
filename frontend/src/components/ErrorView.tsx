import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Compass,
  Home,
  Lock,
  LogIn,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { BrandLogo } from './ui/BrandLogo';
import { ThemeToggle } from './ui/ThemeToggle';
import { useAuth } from '../hooks/useAuth';
import { usePageMeta } from '../hooks/usePageMeta';

export type ErrorKind =
  | 'not_found'
  | 'server_error'
  | 'forbidden'
  | 'unauthorized'
  | 'service_unavailable'
  | 'network_error';

export interface ErrorViewProps {
  kind: ErrorKind;
  title?: string;
  description?: string;
  onRetry?: () => void | Promise<unknown>;
  compact?: boolean;
  showHeader?: boolean;
}

interface ErrorConfig {
  code: string;
  badge: string;
  defaultTitle: string;
  defaultDescription: string;
  accentTone: 'accent' | 'danger' | 'warning';
  Icon: React.ComponentType<{ className?: string }>;
}

const ERROR_CONFIGS: Record<ErrorKind, ErrorConfig> = {
  not_found: {
    code: '404',
    badge: 'Route Unmapped',
    defaultTitle: 'Off the floor plan',
    defaultDescription:
      'The page or workspace route you requested does not exist or may have been moved.',
    accentTone: 'accent',
    Icon: Compass,
  },
  server_error: {
    code: '500',
    badge: 'Execution Fault',
    defaultTitle: 'Something broke on our end',
    defaultDescription:
      'An unexpected server issue interrupted this operation. No technical details were exposed; please retry in a moment.',
    accentTone: 'danger',
    Icon: ServerCrash,
  },
  forbidden: {
    code: '403',
    badge: 'Access Denied',
    defaultTitle: 'Restricted workspace clearance',
    defaultDescription:
      'You do not have permission to view or modify this resource. Only the event owner or an authorized administrator can access it.',
    accentTone: 'warning',
    Icon: Lock,
  },
  unauthorized: {
    code: '401',
    badge: 'Authentication Required',
    defaultTitle: 'Your session needs a fresh sign-in',
    defaultDescription:
      'Your authentication token is missing or has expired. Sign in again to continue right where you left off.',
    accentTone: 'accent',
    Icon: ShieldAlert,
  },
  service_unavailable: {
    code: '503',
    badge: 'Service Unavailable',
    defaultTitle: 'Control plane temporarily offline',
    defaultDescription:
      'A required backend or AI planning service is temporarily unavailable due to maintenance or load. Please try again shortly.',
    accentTone: 'warning',
    Icon: Wrench,
  },
  network_error: {
    code: 'NET',
    badge: 'Connection Lost',
    defaultTitle: 'Unable to reach ThreeShots',
    defaultDescription:
      'Your browser could not connect to the ThreeShots API. Check your internet connection or verify that the backend server is running.',
    accentTone: 'danger',
    Icon: WifiOff,
  },
};

function ErrorVisual({ kind, tone }: { kind: ErrorKind; tone: 'accent' | 'danger' | 'warning' }) {
  const Icon = ERROR_CONFIGS[kind].Icon;
  const toneColor =
    tone === 'danger'
      ? 'text-danger border-danger/30 bg-danger/10'
      : tone === 'warning'
        ? 'text-warning border-warning/30 bg-warning/10'
        : 'text-accentText border-accent/30 bg-accent/10';

  return (
    <div
      className="relative mx-auto flex h-36 w-full max-w-xs items-center justify-center overflow-hidden rounded-lg border border-border bg-surface/60"
      aria-hidden="true"
    >
      {/* Subtle architectural floor-plan grid */}
      <svg
        className="absolute inset-0 h-full w-full opacity-35"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id={`ts-grid-${kind}`} width="20" height="20" patternUnits="userSpaceOnUse">
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              className="text-borderHover"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#ts-grid-${kind})`} />
        <line
          x1="24"
          y1="72"
          x2="112"
          y2="72"
          stroke="currentColor"
          strokeDasharray="4 4"
          strokeWidth="1.2"
          className="text-borderHover"
        />
        <line
          x1="208"
          y1="72"
          x2="296"
          y2="72"
          stroke="currentColor"
          strokeDasharray="4 4"
          strokeWidth="1.2"
          className="text-borderHover"
        />
        <circle cx="44" cy="72" r="4" className="fill-borderHover" />
        <circle cx="276" cy="72" r="4" className="fill-borderHover" />
      </svg>

      {/* Center node emblem */}
      <div className="relative z-10 flex items-center gap-3 rounded-md border border-border bg-card px-4 py-2.5 shadow-card">
        <span className={`flex h-9 w-9 items-center justify-center rounded border ${toneColor}`}>
          <Icon className="h-4 w-4" />
        </span>
        <div className="text-left">
          <div className="font-mono text-[11px] font-semibold tracking-wider text-mutedText">
            STATUS · {ERROR_CONFIGS[kind].code}
          </div>
          <div className="text-xs font-medium text-primaryText">{ERROR_CONFIGS[kind].badge}</div>
        </div>
      </div>
    </div>
  );
}

export function ErrorView({
  kind,
  title,
  description,
  onRetry,
  compact = false,
  showHeader = true,
}: ErrorViewProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const config = ERROR_CONFIGS[kind];
  const isEventRoute = /^\/events\/[^/]+/.test(location.pathname);

  usePageMeta({
    title: `${config.code} · ${config.badge} · ThreeShots`,
    description: config.defaultDescription,
    noIndex: true,
  });

  const resolvedTitle =
    title ||
    (kind === 'not_found' && isEventRoute ? 'Event workspace not found' : config.defaultTitle);

  const resolvedDescription =
    description ||
    (kind === 'not_found' && isEventRoute
      ? 'This event ID is invalid, has been deleted, or belongs to another organizer account.'
      : config.defaultDescription);

  const homeRoute = user ? (user.role === 'admin' ? '/admin' : '/dashboard') : '/';
  const intendedDestination = `${location.pathname}${location.search}`;
  const safeFrom =
    intendedDestination.startsWith('/') &&
    !intendedDestination.startsWith('//') &&
    !intendedDestination.startsWith('/error/')
      ? intendedDestination
      : '/dashboard';

  const handleGoBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(homeRoute, { replace: true });
    }
  };

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      if (onRetry) {
        await onRetry();
      } else {
        window.location.reload();
      }
    } finally {
      setRetrying(false);
    }
  };

  const card = (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      role="alert"
      aria-live="polite"
      className={`relative w-full overflow-hidden rounded-lg border border-border bg-card shadow-card ${
        compact ? 'p-6' : 'max-w-lg p-8'
      }`}
    >
      {/* Tasteful ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
      />

      <div className="relative space-y-5 text-center">
        <ErrorVisual kind={kind} tone={config.accentTone} />

        <div className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight text-primaryText sm:text-2xl">
            {resolvedTitle}
          </h1>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-secondaryText sm:text-sm">
            {resolvedDescription}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          {kind === 'unauthorized' && (
            <Link
              to="/login"
              state={{ from: safeFrom }}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign In
            </Link>
          )}

          {(kind === 'server_error' ||
            kind === 'service_unavailable' ||
            kind === 'network_error') && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {retrying
                ? 'Retrying...'
                : kind === 'network_error'
                  ? 'Retry Connection'
                  : 'Try Again'}
            </button>
          )}

          {(kind === 'not_found' || kind === 'forbidden') && (
            <button
              type="button"
              onClick={handleGoBack}
              className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-4 py-2 text-xs font-medium text-primaryText transition-colors hover:border-borderHover"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Go Back
            </button>
          )}

          <Link
            to={homeRoute}
            className={
              kind === 'not_found' || kind === 'forbidden'
                ? 'inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover'
                : 'inline-flex items-center gap-1.5 rounded border border-border bg-surface px-4 py-2 text-xs font-medium text-primaryText transition-colors hover:border-borderHover'
            }
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Home
          </Link>
        </div>
      </div>
    </motion.div>
  );

  if (compact) {
    return card;
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-primaryText">
      {showHeader && (
        <header className="flex items-center justify-between border-b border-border bg-sidebar/70 px-6 py-3.5 backdrop-blur-sm">
          <Link to={homeRoute} className="inline-flex items-center">
            <BrandLogo />
          </Link>
          <ThemeToggle />
        </header>
      )}
      <main className="flex flex-1 items-center justify-center px-4 py-12">{card}</main>
    </div>
  );
}
