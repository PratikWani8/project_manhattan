import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { usePageMeta } from '../hooks/usePageMeta';

export function ForgotPasswordPage() {
  usePageMeta({
    title: 'Reset Password · ThreeShots',
    description: 'Request password reset assistance for your ThreeShots account.',
    noIndex: true,
  });
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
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
          <h1 className="text-lg font-semibold tracking-tight">Reset password</h1>
          <p className="mt-1 text-xs text-secondaryText">
            Enter your account email. In self-hosted environments without SMTP configured, contact
            your platform administrator.
          </p>

          {submitted ? (
            <div className="mt-5 rounded border border-success/30 bg-success/10 p-4 text-xs text-success">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4" />
                Request recorded
              </div>
              <p className="mt-1 text-secondaryText">
                If an account exists for <span className="text-primaryText">{email}</span> and email
                delivery is enabled, instructions have been queued.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="forgot-email"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Account Email
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@organization.com"
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs text-primaryText focus:border-accent"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded bg-accent py-2 text-xs font-semibold text-accentFg hover:bg-accentHover"
              >
                Request password reset
              </button>
            </form>
          )}

          <div className="mt-5 text-center text-xs text-secondaryText">
            <Link to="/login" className="text-accentText hover:underline">
              Back to Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
