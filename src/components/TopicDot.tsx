import { cn } from '@/lib/utils';

const ERROR_REDS = { from: 10, to: 40 };
const SAFE_HUES = 360 - (ERROR_REDS.to - ERROR_REDS.from);
export const hueOf = (s: string) => (ERROR_REDS.to + [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % SAFE_HUES, 7)) % 360;

export const TopicDot = ({ cat, className }: { cat?: string; className?: string }) => (
  <span
    aria-hidden
    className={cn('inline-block size-2 shrink-0 rounded-full', className)}
    style={{ background: cat ? `oklch(0.7 0.115 ${hueOf(cat)})` : 'var(--muted-foreground)', opacity: cat ? 1 : 0.4 }}
  />
);
