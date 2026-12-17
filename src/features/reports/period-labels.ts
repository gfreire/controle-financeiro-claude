import { formatDate } from "@/lib/utils/date";
import type { ReportDTO, ReportPeriodPreset } from "@/types/dto";

export const PERIOD_LABELS: Record<ReportPeriodPreset, string> = {
  month: "Mês atual",
  lastMonth: "Mês passado",
  last3: "Últimos 3 meses",
  last6: "Últimos 6 meses",
  last12: "Últimos 12 meses",
  year: "Este ano",
  lastYear: "Ano passado",
  all: "Todo o período",
  custom: "Personalizado",
};

export const PERIOD_OPTIONS = Object.entries(PERIOD_LABELS) as [ReportPeriodPreset, string][];

/** "Este ano" / "10/01/2026 – 20/01/2026" / "10/01/2026 – hoje" — the period as the user picked it. */
export function describeReportPeriod(
  report: Pick<ReportDTO, "periodPreset" | "periodStart" | "periodEnd" | "periodStartToday" | "periodEndToday">
): string {
  if (report.periodPreset === "custom") {
    if (report.periodStartToday && report.periodEndToday) return "Hoje";
    const start = report.periodStartToday ? "Hoje" : report.periodStart && formatDate(report.periodStart);
    const end = report.periodEndToday ? "hoje" : report.periodEnd && formatDate(report.periodEnd);
    if (start && end) return `${start} – ${end}`;
  }
  return PERIOD_LABELS[report.periodPreset];
}

export const CARD_BASIS_LABELS: Record<ReportDTO["cardBasis"], string> = {
  competence: "Parcelas por mês",
  purchase: "Compra pelo valor cheio",
};
