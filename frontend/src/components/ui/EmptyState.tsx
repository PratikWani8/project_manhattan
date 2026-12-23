import React from 'react';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-card/60 px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface text-secondaryText">
        {icon}
      </div>
      <h3 className="text-sm font-medium text-primaryText">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-secondaryText">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
