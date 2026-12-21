"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { RotateCcw } from "lucide-react";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpHint } from "@/components/ui/help-hint";
import { formatCurrency } from "@/lib/utils/currency";
import { chartTooltipStyle } from "@/components/ui/chart-tooltip";
import { SingleValueSummary } from "@/components/ui/single-value-summary";
import type { DebtDTO } from "@/types/dto";

const PAYABLE_SHADES = [
  "var(--color-danger-600)",
  "var(--color-danger-500)",
  "var(--color-danger-300)",
  "var(--color-danger-700)",
  "var(--color-danger-800)",
];
const RECEIVABLE_SHADES = [
  "var(--color-success-600)",
  "var(--color-success-500)",
  "var(--color-success-300)",
  "var(--color-success-700)",
  "var(--color-success-800)",
];

function DebtPie({
  title,
  debts,
  shades,
  disabledIds,
  onToggle,
  onReset,
}: {
  title: string;
  debts: DebtDTO[];
  shades: string[];
  disabledIds: Set<string>;
  onToggle: (id: string) => void;
  onReset: () => void;
}) {
  const active = debts.filter((d) => !disabledIds.has(d.id));
  const total = active.reduce((sum, d) => sum + d.remainingBalance, 0);
  const data = active.map((d) => ({ id: d.id, name: d.agent, value: d.remainingBalance }));
  const hasHidden = debts.some((d) => disabledIds.has(d.id));
  const isEmpty = data.length === 0;
  // Recharts renders nothing at all for an empty `data` array — the ring just vanishes.
  // Feed it a single neutral placeholder sector instead so the donut outline stays visible.
  const chartData = isEmpty ? [{ id: "__empty__", name: "", value: 1 }] : data;

  return (
    <Card elevation="sm" className="sm:min-h-[260px]">
      <div className="flex items-center gap-2">
        {hasHidden && (
          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1 p-1.5 -m-1.5 text-text/65 hover:text-accent"
            aria-label="Mostrar todas as dívidas"
          >
            <RotateCcw className="size-4" strokeWidth={1.5} />
          </button>
        )}
        <CardTitle>{title}</CardTitle>
        <HelpHint id="debts.pie" title={title}>
          <p>Cada fatia é uma dívida ativa, pelo tamanho do saldo que ainda falta.</p>
          <p>Clique numa dívida (fatia ou legenda) pra tirá-la do gráfico e do total — é só um recorte visual, não apaga nada.</p>
        </HelpHint>
      </div>
      {debts.length === 1 ? (
        // One debt: a 100% ring says nothing (auditoria U8) — just the figure.
        <SingleValueSummary name={debts[0].agent} color={shades[0]} value={debts[0].remainingBalance} />
      ) : (
      <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto]">
        <div className="relative h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                innerRadius="55%"
                outerRadius="85%"
                paddingAngle={isEmpty ? 0 : 1}
                onClick={isEmpty ? undefined : (_, index) => onToggle(data[index].id)}
                cursor={isEmpty ? "default" : "pointer"}
              >
                {isEmpty ? (
                  <Cell key="__empty__" fill="var(--color-divider)" stroke="var(--color-bg)" strokeWidth={1} />
                ) : (
                  data.map((entry) => {
                    const originalIndex = debts.findIndex((d) => d.id === entry.id);
                    return (
                      <Cell
                        key={entry.id}
                        fill={shades[originalIndex % shades.length]}
                        stroke="var(--color-bg)"
                        strokeWidth={1}
                      />
                    );
                  })
                )}
              </Pie>
              {!isEmpty && <Tooltip formatter={(value) => formatCurrency(Number(value))} {...chartTooltipStyle} />}
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xs uppercase tracking-wide opacity-70">Total</span>
            <span className="text-sm font-semibold tabular-nums">{formatCurrency(total)}</span>
          </div>
        </div>
        <ul className="flex flex-col gap-1.5 text-xs">
          {debts.map((d, i) => {
            const disabled = disabledIds.has(d.id);
            return (
              <li
                key={d.id}
                onClick={() => onToggle(d.id)}
                className={`flex cursor-pointer items-center gap-1.5 select-none ${disabled ? "opacity-40" : ""}`}
              >
                <span
                  className="size-2.5 shrink-0"
                  style={{ background: disabled ? "var(--color-divider)" : shades[i % shades.length] }}
                />
                <span className={`flex-1 truncate ${disabled ? "line-through" : ""}`}>{d.agent}</span>
                <span className="opacity-70 tabular-nums">{formatCurrency(d.remainingBalance)}</span>
              </li>
            );
          })}
        </ul>
      </div>
      )}
    </Card>
  );
}

/**
 * Two simple pies (a pagar / a receber) so the Dívidas page opens with an at-a-glance read,
 * not just a list. Each side only renders if it actually has an active debt with balance —
 * per the "soft-delete on zero" rule (AI_CONTEXT.md "Dívidas"), a settled debt already drops
 * out of `getDebts()`, so this is mostly a guard against an empty/all-zero side.
 *
 * Clicking a debt (slice or legend row) toggles it out of the chart/total — purely a local
 * view-state affordance for isolating a subset visually, not a data mutation.
 */
export function DebtsCharts({
  debts,
  payableTitle = "Dívidas a pagar",
  receivableTitle = "Dívidas a receber",
}: {
  debts: DebtDTO[];
  payableTitle?: string;
  receivableTitle?: string;
}) {
  const [disabledIds, setDisabledIds] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setDisabledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const payable = debts.filter((d) => d.side === "PAYABLE" && d.remainingBalance > 0);
  const receivable = debts.filter((d) => d.side === "RECEIVABLE" && d.remainingBalance > 0);

  if (payable.length === 0 && receivable.length === 0) return null;

  const bothSides = payable.length > 0 && receivable.length > 0;

  const resetSide = (sideDebts: DebtDTO[]) => {
    setDisabledIds((prev) => {
      const next = new Set(prev);
      for (const d of sideDebts) next.delete(d.id);
      return next;
    });
  };

  return (
    <div className={`grid grid-cols-1 gap-4 ${bothSides ? "sm:grid-cols-2" : ""}`}>
      {payable.length > 0 && (
        <DebtPie
          title={payableTitle}
          debts={payable}
          shades={PAYABLE_SHADES}
          disabledIds={disabledIds}
          onToggle={toggle}
          onReset={() => resetSide(payable)}
        />
      )}
      {receivable.length > 0 && (
        <DebtPie
          title={receivableTitle}
          debts={receivable}
          shades={RECEIVABLE_SHADES}
          disabledIds={disabledIds}
          onToggle={toggle}
          onReset={() => resetSide(receivable)}
        />
      )}
    </div>
  );
}
