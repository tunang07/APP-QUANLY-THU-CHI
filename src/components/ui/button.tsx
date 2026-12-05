import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 max-w-full whitespace-normal text-center leading-snug font-semibold transition-all duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 rounded-2xl cursor-pointer [&>svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-emerald-500 text-zinc-950 hover:bg-emerald-400 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.45)]',
        secondary:
          'bg-elevated-bg text-text-main border border-subtle-border hover:opacity-90',
        indigo:
          'bg-indigo-500 text-white hover:bg-indigo-400 shadow-[0_8px_24px_-6px_rgba(99,102,241,0.45)]',
        danger:
          'bg-rose-500/15 text-rose-500 border border-rose-500/25 hover:bg-rose-500/25',
        ghost: 'bg-transparent text-text-sub hover:bg-elevated-bg',
      },
      size: {
        default: 'min-h-[44px] px-3.5 py-2.5 text-[13px]',
        sm: 'min-h-[38px] px-3 py-1.5 text-xs rounded-xl',
        lg: 'min-h-[48px] px-4 py-3 text-sm rounded-[18px]',
        icon: 'min-h-[44px] min-w-[44px] p-0 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
