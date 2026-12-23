import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { UserRole } from '../types';
import { ErrorView } from './ErrorView';

export function ProtectedRoute({
  children,
  requireRole,
}: {
  children: React.ReactNode;
  requireRole?: UserRole;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-xs text-secondaryText">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" state={{ from }} replace />;
  }

  if (requireRole && user.role !== requireRole) {
    return (
      <ErrorView
        kind="forbidden"
        description="This area requires administrator privileges. Switch to an admin account or return to your operations dashboard."
      />
    );
  }

  return <>{children}</>;
}
