import * as React from 'react';
import { cn } from '@/lib/utils';

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[22px] bg-card-bg border border-subtle-border shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:shadow-none transition-colors',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
