import { CurrencyCode, DateFormatOption, DisplayCurrencyMode } from '../types';

export const DEFAULT_USD_TO_LKR = 300;

export function formatMoney(
  amount: number,
  currency: CurrencyCode,
  options?: { compact?: boolean; decimals?: number }
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const decimals = options?.decimals ?? (currency === 'LKR' ? 0 : 2);

  if (options?.compact) {
    const abs = Math.abs(safeAmount);
    if (abs >= 1_000_000) {
      return `${currency} ${(safeAmount / 1_000_000).toFixed(2)}M`;
    }
    if (abs >= 10_000) {
      return `${currency} ${(safeAmount / 1_000).toFixed(1)}K`;
    }
  }

  return `${currency} ${safeAmount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: DisplayCurrencyMode,
  usdToLkr = DEFAULT_USD_TO_LKR
): number {
  if (from === to) return amount;
  if (from === 'USD' && to === 'LKR') return amount * usdToLkr;
  return amount / usdToLkr;
}

export function formatDate(isoDate: string | undefined, format: DateFormatOption = 'MMM DD, YYYY'): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;

  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');

  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  if (format === 'DD/MM/YYYY') return `${dd}/${mm}/${yyyy}`;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${monthNames[parsed.getMonth()]} ${dd}, ${yyyy}`;
}

export function formatRelativeTime(isoDateTime: string): string {
  const then = new Date(isoDateTime).getTime();
  if (Number.isNaN(then)) return isoDateTime;
  const now = Date.now();
  const diffMin = Math.round((now - then) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(isoDateTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function isInvoiceOverdue(dueDate: string | undefined, status: string): boolean {
  if (!dueDate || status === 'paid') return false;
  const due = new Date(`${dueDate}T23:59:59`).getTime();
  return due < Date.now();
}
