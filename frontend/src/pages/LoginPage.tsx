import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck, CalendarCheck2, AlertCircle } from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useAuth } from '../hooks/useAuth';
import { usePageMeta } from '../hooks/usePageMeta';
import { ApiError } from '../services/api';

function resolveSafeRedirect(state: unknown, defaultRoute: string): string {
  const candidate =
    state && typeof state === 'object' && 'from' in state
      ? (state as { from?: unknown }).from
      : undefined;
  if (
    typeof candidate === 'string' &&
    candidate.startsWith('/') &&
    !candidate.startsWith('//') &&
    candidate !== '/login' &&
    candidate !== '/register'
  ) {
    return candidate;
  }
  return defaultRoute;
}

export function LoginPage() {
  usePageMeta({
    title: 'Sign In · ThreeShots',
    description: 'Sign in to your ThreeShots AI multi-agent event operations workspace.',
    noIndex: true,
  });
  const { login, quickLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickLoading, setQuickLoading] = useState<'admin' | 'organizer' | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password, remember);
      const fallback = user.role === 'admin' ? '/admin' : '/dashboard';
      navigate(resolveSafeRedirect(location.state, fallback), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (role: 'admin' | 'organizer') => {
    setError(null);
    setQuickLoading(role);
    try {
      const user = await quickLogin(role);
      const fallback = user.role === 'admin' ? '/admin' : '/dashboard';
      navigate(resolveSafeRedirect(location.state, fallback), { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message}. Ensure backend database is seeded (npm run seed).`
          : 'Quick login failed'
      );
    } finally {
      setQuickLoading(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-canvas px-4 py-12 text-primaryText">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center">
            <BrandLogo />
          </Link>
          <ThemeToggle />
        </div>

        <div className="rounded-md border border-border bg-card p-6 shadow-card">
          <h1 className="text-lg font-semibold tracking-tight">Sign in to workspace</h1>
          <p className="mt-1 text-xs text-secondaryText">
            Access your AI multi-agent event operations.
          </p>

          {error && (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-4 flex items-start gap-2 rounded border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-xs font-medium text-secondaryText"
              >
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@organization.com"
                className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs text-primaryText placeholder-mutedText focus:border-accent"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="login-password" className="text-xs font-medium text-secondaryText">
                  Password
                </label>
                <Link to="/forgot-password" className="text-[11px] text-accentText hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 pr-9 text-xs text-primaryText placeholder-mutedText focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-2 text-mutedText hover:text-primaryText"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-secondaryText">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border bg-inputBg"
              />
              Remember Me
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-accent py-2 text-xs font-semibold text-accentFg hover:bg-accentHover disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-secondaryText">
            Need a personal workspace?{' '}
            <Link to="/register" className="text-accentText hover:underline">
              Create an account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
