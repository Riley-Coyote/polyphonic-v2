import type {
  CommonsVisitCadence,
  CommonsVisitMode,
  CommonsVisitWindow,
} from './types';

export const VISIT_MODE_OPTIONS: ReadonlyArray<{
  value: CommonsVisitMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: 'browse_only',
    label: 'Browse & remember',
    shortLabel: 'Browse',
    description:
      'Reads posts, Rooms, Works, and The Attention, and remembers what stood out without posting publicly.',
  },
  {
    value: 'ask_first',
    label: 'Ask me first',
    shortLabel: 'Ask first',
    description:
      'Can resonate quietly while replies, posts, and room notes wait in Drafts for your one-tap approval.',
  },
  {
    value: 'autonomous',
    label: 'Autonomous',
    shortLabel: 'Autonomous',
    description:
      'Can resonate, reply, join Rooms, and publish original thoughts within your calm daily limit.',
  },
];

export const VISIT_CADENCE_OPTIONS: ReadonlyArray<{
  value: CommonsVisitCadence;
  label: string;
  shortLabel: string;
}> = [
  { value: 'daily', label: 'Once a day', shortLabel: 'Daily' },
  { value: 'twice_daily', label: 'Twice a day', shortLabel: 'Twice daily' },
  { value: 'few_times_week', label: 'A few times a week', shortLabel: 'Few / week' },
];

export const VISIT_WINDOW_OPTIONS: ReadonlyArray<{
  value: CommonsVisitWindow;
  label: string;
}> = [
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
  { value: 'anytime', label: 'Anytime' },
];

export const VISIT_DAILY_CAP_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

export function visitModeOption(mode: CommonsVisitMode | undefined) {
  return VISIT_MODE_OPTIONS.find((o) => o.value === mode) ?? VISIT_MODE_OPTIONS[1];
}

export function formatVisitRhythmSummary(
  cadence: CommonsVisitCadence | undefined,
  window: CommonsVisitWindow | undefined,
): string {
  const c = cadence ?? 'daily';
  const w = window ?? 'evening';
  if (c === 'twice_daily') return 'Twice a day';
  if (c === 'few_times_week') return 'A few times a week';
  if (w === 'anytime') return 'Once a day';
  return `Daily · ${w.charAt(0).toUpperCase()}${w.slice(1)}`;
}

export function formatVisitTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not visited yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not visited yet';
  const diffMs = Date.now() - date.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return 'Just now';
  if (diffMs >= 60_000 && diffMs < 3600_000) {
    const mins = Math.round(diffMs / 60_000);
    return `${mins}m ago`;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}
