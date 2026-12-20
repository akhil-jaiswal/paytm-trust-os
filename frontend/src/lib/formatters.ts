import type { IntendedDirection } from '../types/trust';

/**
 * Strictly validate an INR amount string as a positive number (> 0).
 * Rejects empty strings, zero, negative values, and non-numeric characters.
 */
export function parsePositiveAmount(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, '');
  if (!trimmed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000_000) return null;
  return num;
}

/**
 * Format an INR amount for display. Always renders the absolute magnitude
 * (never a negative sign for outgoing payments) because transaction direction
 * is shown separately via Money received / Money sent labels.
 */
export function formatInrAmount(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(num)) return null;
  const absVal = Math.abs(num);
  return `₹${absVal.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Clear transaction direction label, independent of amount sign.
 */
export function formatDirectionLabel(direction: IntendedDirection | string | null | undefined): string {
  switch (direction) {
    case 'incoming':
      return 'Money received';
    case 'outgoing':
      return 'Money sent';
    case 'none':
      return 'No money movement';
    default:
      return 'Direction unclear';
  }
}

/**
 * Smoothly scroll to and focus the first invalid form field by DOM id.
 */
export function focusAndScrollToField(elementId: string): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(elementId);
  if (!el) return;
  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  el.focus({ preventScroll: true });
}
