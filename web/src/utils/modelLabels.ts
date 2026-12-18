import type { ModelOption } from '@antigravity-space/shared';

function humanizeSlug(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) return '';
  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function ensureModelOptions(
  options: readonly ModelOption[],
  currentValue: string,
): readonly ModelOption[] {
  const trimmed = currentValue.trim();
  if (!trimmed) return options;
  if (options.some((opt) => opt.value === trimmed)) return options;
  return [{ value: trimmed, name: humanizeSlug(trimmed) }, ...options];
}

export function formatModelName(options: readonly ModelOption[], value: string): string {
  const trimmed = value.trim();
  const match = options.find((opt) => opt.value === trimmed);
  return match ? match.name : humanizeSlug(trimmed);
}

export function formatShortModelName(options: readonly ModelOption[], value: string): string {
  const full = formatModelName(options, value);
  if (!full) return '';
  const stripped = full
    .replace(/^Gemini\s+4(?:\.0)?\s+/i, '')
    .replace(/^Gemini\s+/i, '')
    .replace(/^Claude\s+/i, '')
    .trim();
  return stripped.length > 0 ? stripped : full;
}

export function formatThoughtName(options: readonly ModelOption[], value: string): string {
  const trimmed = value.trim();
  const match = options.find((opt) => opt.value === trimmed);
  return match ? match.name : humanizeSlug(trimmed);
}

export function formatTurnTimestamp(iso: string | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}
