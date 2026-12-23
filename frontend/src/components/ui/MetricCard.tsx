import React from 'react';

export function MetricCard({
  label,
  value,
  subtext,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
}) {
  const valueColors = {
    default: 'text-primaryText',
    accent: 'text-accentText',
    success: 'text-success',
    warning: 'text-warning',
    danger: 'text-danger',
  };

  return (
    <div className="rounded-md border border-border bg-card p-4 shadow-card">
      <div className="flex items-center justify-between text-xs text-secondaryText">
        <span>{label}</span>
        {icon && <span className="text-mutedText">{icon}</span>}
      </div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight ${valueColors[tone]}`}>
        {value}
      </div>
      {subtext && <div className="mt-1 text-xs text-mutedText">{subtext}</div>}
    </div>
  );
}
