"use client";

import { useState } from "react";
import type { Module } from "@prisma/client";
import { Check, Copy, Printer, X } from "lucide-react";
import type { DashboardStats, FinanceSnapshot, KanbanColumn } from "../../types";
import { MONTH_NAMES, isCardOverdue } from "../../types";

interface ExecutiveReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  stats: DashboardStats | null;
  modules: Module[];
  columns: KanbanColumn[];
  finance: FinanceSnapshot | null;
  selectedMonth: number;
  selectedYear: number;
}

export function ExecutiveReportModal({
  isOpen,
  onClose,
  stats,
  modules,
  columns,
  finance,
  selectedMonth,
  selectedYear,
}: ExecutiveReportModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !stats) return null;

  // Desestruturação segura para garantir imutabilidade e tipagem
  const { total: totalTasks, completed: totalCompleted, completionRate, inProgress, todo, moduleMetrics } = stats;

  const overdueCards = columns.flatMap((col) =>
    col.cards.filter((card) => !card.completed && !col.isDone && isCardOverdue(card.dueDate))
  );
  const urgentCards = columns.flatMap((col) =>
    col.cards.filter((card) => !card.completed && !col.isDone && (card.priority === "Urgente" || card.priority === "Alta"))
  );
  const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const period = `${MONTH_NAMES[selectedMonth]} de ${selectedYear}`;
  const topExpenses = finance?.topExpenses ?? [];
  const byModule = modules
    .map((m) => ({ title: m.title, ...(finance?.moduleSpend?.[m.id] ?? { spent: 0, budget: null }) }))
    .filter((m) => m.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  // Categorias que não são módulos (ex.: contas de casa) entram numa linha só, para a soma fechar
  const rest = (finance?.expense ?? 0) - byModule.reduce((sum, m) => sum + m.spent, 0);
  if (rest > 0.005) byModule.push({ title: "Outras categorias", spent: rest, budget: null });
  const late = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "");

  function handleCopySummary() {
    const lines = [
      `Relatório de ${period}`,
      "",
      "Dinheiro",
      `Entradas: ${money(finance?.income ?? 0)}`,
      `Saídas: ${money(finance?.expense ?? 0)}`,
      `Saldo: ${money(finance?.balance ?? 0)}`,
      `A pagar: ${money(finance?.pending ?? 0)}`,
      ...(byModule.length ? ["", "Saídas por módulo", ...byModule.map((m) => `- ${m.title}: ${money(m.spent)}`)] : []),
      "",
      "Tarefas",
      `${totalCompleted} de ${totalTasks} concluídas (${completionRate}%)`,
      `${inProgress + todo} em aberto, ${overdueCards.length} atrasadas, ${urgentCards.length} de prioridade alta`,
      ...overdueCards.map((c) => `- Atrasada: ${c.title} (${late(c.dueDate)})`),
    ];
    void navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-2 sm:p-4" onClick={onClose}>
      <div className="bg-[#161618] border border-slate-800 w-full max-w-3xl rounded-xl shadow-xl flex flex-col max-h-[92vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-b border-slate-800 shrink-0">
          <h3 className="text-sm font-medium text-white">Relatório mensal</h3>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleCopySummary} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer">
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copiado" : "Copiar"}
            </button>
            <button type="button" onClick={() => window.print()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-900 text-xs font-medium hover:bg-white cursor-pointer">
              <Printer size={14} /> PDF
            </button>
            <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-white cursor-pointer" aria-label="Fechar"><X size={18} /></button>
          </div>
        </div>

        <article id="relatorio" className="p-6 sm:p-8 overflow-y-auto space-y-7 text-sm">
          <header>
            <h1 className="text-xl font-semibold text-white">{period}</h1>
            <p className="text-xs text-slate-500">Pends · gerado em {new Date().toLocaleDateString("pt-BR")}</p>
          </header>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-slate-800 py-4">
            {([["Entradas", finance?.income], ["Saídas", finance?.expense], ["Saldo", finance?.balance], ["A pagar", finance?.pending]] as const).map(([label, v]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-lg font-semibold text-white">{money(v ?? 0)}</dd>
              </div>
            ))}
          </dl>

          {byModule.length > 0 && (
            <ReportTable
              title="Saídas por módulo"
              head={["Módulo", "Gasto", "Teto"]}
              rows={byModule.map((m) => [m.title, money(m.spent), m.budget ? money(m.budget) : "sem teto"])}
            />
          )}
          {topExpenses.length > 0 && (
            <ReportTable
              title="Maiores despesas"
              head={["Descrição", "Valor", "Situação"]}
              rows={topExpenses.map((t) => [t.description, money(t.amount), t.paid ? "paga" : "em aberto"])}
            />
          )}
          <ReportTable
            title={`Tarefas: ${totalCompleted} de ${totalTasks} concluídas (${completionRate}%)`}
            head={["Módulo", "Abertas", "Concluídas"]}
            rows={moduleMetrics.map((m) => [m.title, String(m.pending), `${m.done} (${m.percent}%)`])}
          />
          {overdueCards.length > 0 ? (
            <ReportTable
              title="Tarefas atrasadas"
              head={["Tarefa", "Módulo", "Venceu em"]}
              rows={overdueCards.map((c) => [c.title, c.module?.title ?? "Geral", late(c.dueDate)])}
            />
          ) : (
            <p className="text-slate-500">Nenhuma tarefa atrasada.</p>
          )}
        </article>
      </div>
    </div>
  );
}

function ReportTable({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <section>
      <h2 className="text-sm font-medium text-white mb-2">{title}</h2>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-700 text-slate-500">
            {head.map((h, i) => <th key={h} className={`py-1.5 font-normal ${i ? "text-right pl-3" : "text-left"}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k} className="border-b border-slate-800/60">
              {r.map((c, i) => <td key={i} className={`py-1.5 ${i ? "text-right pl-3 text-slate-400 whitespace-nowrap" : "text-slate-200"}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
