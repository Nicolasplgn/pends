"use client";

// Mês a mês (3 para trás, o escolhido e 3 para frente): dinheiro OU tarefas, um eixo por vez.

import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceSnapshot, KanbanColumn } from "../../types";
import { MONTH_NAMES } from "../../types";
import { CHART, axisProps, tooltipProps, shortMoney } from "../shared/chart";

interface PulseChartProps {
  finance: FinanceSnapshot | null;
  columns: KanbanColumn[];
  selectedMonth: number;
  selectedYear: number;
  /** Arquivadas por mês ("AAAA-M"): o quadro só tem as que ainda não foram arquivadas. */
  archivedByMonth?: Record<string, { criadas: number; concluidas: number }>;
  onOpenFinances?: () => void;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function PulseChart({ finance, columns, selectedMonth, selectedYear, archivedByMonth, onOpenFinances }: PulseChartProps) {
  const [series, setSeries] = useState<"dinheiro" | "tarefas">("dinheiro");

  const data = useMemo(() => {
    const cards = columns.flatMap((c) => c.cards.map((card) => ({ ...card, isDone: c.isDone })));
    const months = [...(finance?.history ?? []), ...(finance?.outlook ?? [])];
    // 3 meses para trás, o mês escolhido e 3 para frente
    return Array.from({ length: 7 }).map((_, i) => {
      const offset = i - 3;
      const d = new Date(selectedYear, selectedMonth + offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const inMonth = (v: Date | string | null | undefined) => {
        if (!v) return false;
        const x = new Date(v);
        return x.getFullYear() === y && x.getMonth() === m;
      };
      const h = months.find((x) => x.year === y && x.month === m);
      const arq = archivedByMonth?.[`${y}-${m}`];
      return {
        offset,
        name: `${MONTH_NAMES[m].slice(0, 3)}${m === 0 ? `/${String(y).slice(2)}` : ""}${offset > 0 ? "*" : ""}`,
        entradas: h?.income ?? 0,
        saidas: h?.expense ?? 0,
        saldo: h?.balance ?? 0,
        criadas: cards.filter((c) => inMonth(c.createdAt)).length + (arq?.criadas ?? 0),
        concluidas: cards.filter((c) => (c.completed || c.isDone) && inMonth(c.completedAt ?? (c.isDone ? c.updatedAt : null))).length + (arq?.concluidas ?? 0),
        prazos: cards.filter((c) => !c.completed && !c.isDone && inMonth(c.dueDate)).length,
      };
    });
  }, [finance, columns, selectedMonth, selectedYear, archivedByMonth]);

  const money = series === "dinheiro";

  return (
    <section>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-sm font-medium text-slate-200">Mês a mês</h2>
        <div className="flex items-center gap-1">
          {([["dinheiro", "Dinheiro"], ["tarefas", "Tarefas"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setSeries(k)} aria-pressed={series === k} className={`px-2 py-1 rounded-md text-xs cursor-pointer ${series === k ? "bg-slate-800 text-white" : "text-slate-500 hover:text-white"}`}>
              {l}
            </button>
          ))}
          {onOpenFinances && <button type="button" onClick={onOpenFinances} className="ml-3 text-xs text-slate-400 hover:text-white cursor-pointer">Abrir finanças</button>}
        </div>
      </div>

      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 0, left: -8, bottom: 0 }} barGap={2}>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey="name" {...axisProps} />
            <YAxis {...axisProps} allowDecimals={false} tickFormatter={money ? shortMoney : undefined} />
            <Tooltip {...tooltipProps} formatter={(v) => (money ? brl(Number(v)) : Number(v))} />
            {money && <Bar dataKey="entradas" name="Entradas" fill={CHART.income} radius={[3, 3, 0, 0]} maxBarSize={18} />}
            {money && <Bar dataKey="saidas" name="Saídas" fill={CHART.expense} radius={[3, 3, 0, 0]} maxBarSize={18} />}
            {money && <Line dataKey="saldo" name="Saldo" stroke={CHART.accent} strokeWidth={2} dot={{ r: 3 }} />}
            {!money && <Bar dataKey="criadas" name="Criadas" fill={CHART.main} radius={[3, 3, 0, 0]} maxBarSize={18} />}
            {!money && <Bar dataKey="concluidas" name="Concluídas" fill={CHART.income} radius={[3, 3, 0, 0]} maxBarSize={18} />}
            {!money && <Line dataKey="prazos" name="Prazos abertos" stroke={CHART.warn} strokeWidth={2} dot={{ r: 3 }} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-slate-600 mt-1">* meses futuros mostram só o que já está lançado.</p>
    </section>
  );
}
