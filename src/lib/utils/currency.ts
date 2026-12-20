const BRL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function formatCurrency(value: number): string {
  // "-R$ 400,00": a line may break right after a hyphen-minus that precedes a letter, which left
  // the "-" alone at the end of one line and the value on the next (mobile audit, B10). A WORD
  // JOINER (invisible) glues them everywhere this string is rendered; parseCurrencyInput drops it.
  return BRL_FORMATTER.format(value).replace(/^-/, "-\u2060");
}

const COMPACT_FORMATTER = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * Short number for chart axes: "800", "2,6 mil", "1,5 mi". No "R$" and no cents — the chart's
 * title already says it's money, and "R$ 800,00" didn't fit the axis on a phone. pt-BR decimal
 * comma: the old "R$ 2.6mil" read as two thousand six hundred *thousand* to a Brazilian eye.
 */
export function formatCompactAmount(value: number): string {
  return COMPACT_FORMATTER.format(value);
}

export function parseCurrencyInput(raw: string): number {
  const normalized = raw
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : 0;
}
