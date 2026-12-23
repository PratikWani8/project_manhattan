import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Dark mode, switch to light mode' : 'Light mode, switch to dark mode'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className={`inline-flex items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-secondaryText shadow-card transition-colors hover:border-borderHover hover:bg-surface hover:text-primaryText ${className}`}
    >
      {isDark ? (
        <Moon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
      ) : (
        <Sun className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{isDark ? 'Dark' : 'Light'}</span>
    </button>
  );
}
