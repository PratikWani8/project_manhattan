import React from 'react';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const toneStyles: Record<Tone, { dot: string; text: string; bg: string }> = {
  neutral: { dot: 'bg-secondaryText', text: 'text-secondaryText', bg: 'bg-surface border-border' },
  accent: {
    dot: 'bg-accent',
    text: 'text-accentText',
    bg: 'bg-accent/10 border-accent/25',
  },
  success: {
    dot: 'bg-success',
    text: 'text-success',
    bg: 'bg-success/10 border-success/25',
  },
  warning: {
    dot: 'bg-warning',
    text: 'text-warning',
    bg: 'bg-warning/10 border-warning/25',
  },
  danger: {
    dot: 'bg-danger',
    text: 'text-danger',
    bg: 'bg-danger/10 border-danger/25',
  },
};

export function getVerificationTone(status: string): Tone {
  if (status === 'verified' || status === 'approved' || status === 'completed') return 'success';
  if (
    status === 'in_progress' ||
    status === 'thinking' ||
    status === 'executing' ||
    status === 'reviewing'
  )
    return 'accent';
  if (status === 'requires_manual_review' || status === 'changes_requested' || status === 'warning')
    return 'warning';
  if (status === 'failed' || status === 'rejected' || status === 'critical' || status === 'high')
    return 'danger';
  return 'neutral';
}

export function StatusBadge({
  label,
  tone = 'neutral',
  pulse = false,
}: {
  label: string;
  tone?: Tone;
  pulse?: boolean;
}) {
  const s = toneStyles[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium tracking-tight ${s.bg} ${s.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot} ${pulse ? 'animate-pulse' : ''}`} />
      {label}
    </span>
  );
}
