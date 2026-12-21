import { formatCurrency } from "@/lib/utils/currency";

/**
 * What a donut becomes when it would have a single slice (auditoria U8): a 100% ring says nothing
 * and takes ~370px on a phone, so just the figure and what it is.
 */
export function SingleValueSummary({
  name,
  color,
  value,
  label,
  subLabel,
}: {
  name: string;
  color: string;
  /** Big figure, already formatted. Defaults to `formatCurrency(amount)` of the entry. */
  label?: string;
  value: number;
  subLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-1 py-2">
      <span className="text-2xl font-semibold tabular-nums">{label ?? formatCurrency(value)}</span>
      <span className="flex items-center gap-1.5 text-xs text-text/70">
        <span className="size-2.5 shrink-0" style={{ background: color }} />
        <span className="truncate">{name}</span>
        {subLabel && <span>· {subLabel}</span>}
      </span>
    </div>
  );
}
