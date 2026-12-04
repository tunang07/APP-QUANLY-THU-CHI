import { cn } from '@/lib/utils';

interface WalletBadgeProps {
  name: string;
  icon: string;
  color: string;
  bankCode?: string;
  compact?: boolean;
  className?: string;
}

export function WalletBadge({
  name,
  icon,
  color,
  bankCode,
  compact = false,
  className,
}: WalletBadgeProps) {
  if (compact) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium',
          className
        )}
        style={{
          backgroundColor: `${color}1C`,
          color,
          border: `1px solid ${color}30`,
        }}
      >
        <span>{icon}</span>
        <span className="truncate max-w-[90px]">{bankCode && bankCode !== 'CASH' && bankCode !== 'MOMO_POSTPAID' ? bankCode : name}</span>
      </span>
    );
  }

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0"
        style={{
          background: `linear-gradient(135deg, ${color}35, ${color}15)`,
          border: `1px solid ${color}40`,
        }}
      >
        {icon}
      </div>
      <span className="text-sm font-semibold text-text-main truncate">
        {name}
      </span>
    </div>
  );
}
