import { cn } from '@/lib/utils';
import { useThemeStore } from '@/store/useThemeStore';

export function RhythmLogoMark({ className }: { className?: string }) {
  const { resolvedTheme } = useThemeStore();
  return (
    <img
      src={resolvedTheme === 'dark' ? '/logo-dark.svg' : '/logo-light.svg'}
      alt="Auto Task"
      className={cn(
        'w-9 h-9 rounded-[8px] object-cover shrink-0',
        className
      )}
    />
  );
}

export function PulseWaveGraphic({
  active = false,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 240 44"
      className={cn('w-full h-11 overflow-visible', className)}
      fill="none"
      aria-hidden="true"
    >
      {active ? (
        <polyline
          points="0,22 42,22 52,12 62,32 72,22 108,22 118,8 128,36 138,22 178,22 186,15 194,29 202,22 240,22"
          stroke="var(--lime)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <polyline
          points="0,22 98,22 108,16 118,28 128,22 240,22"
          stroke="var(--forest-muted)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
