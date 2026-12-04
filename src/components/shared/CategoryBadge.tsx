import { cn } from '@/lib/utils';

interface CategoryBadgeProps {
  icon: string;
  color: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Huy hiệu danh mục 3D-vivid Squircle chuẩn iOS (hiển thị tức thì 0KB băng thông, 100% offline)
 */
export function CategoryBadge({
  icon,
  color,
  size = 'md',
  className,
}: CategoryBadgeProps) {
  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 rounded-xl text-lg'
      : size === 'lg'
        ? 'w-12 h-12 rounded-[18px] text-2xl'
        : 'w-11 h-11 rounded-2xl text-xl';

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none shadow-inner',
        sizeClass,
        className
      )}
      style={{
        background: `linear-gradient(145deg, ${color}29 0%, ${color}14 100%)`,
        border: `1px solid ${color}38`,
      }}
    >
      <span className="drop-shadow-[0_2px_3px_rgba(0,0,0,0.22)] leading-none">
        {icon}
      </span>
    </div>
  );
}
