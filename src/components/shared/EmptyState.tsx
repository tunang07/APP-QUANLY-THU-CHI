import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';

interface EmptyStateProps {
  emoji: string;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({
  emoji,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <Card className="p-6 text-center flex flex-col items-center justify-center gap-3 border-dashed">
      <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-3xl">
        {emoji}
      </div>
      <div className="space-y-1 max-w-[260px]">
        <h3 className="text-base font-bold text-text-main">{title}</h3>
        <p className="text-xs leading-relaxed text-text-sub">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </Card>
  );
}
