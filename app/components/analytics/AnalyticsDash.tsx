"use client";

import { useMemo, useState } from "react";
import type { Module, Project } from "@prisma/client";
import { FileText, Circle, CheckCircle2 } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { CHART, axisProps, tooltipProps } from "../shared/chart";

import type { DashboardStats, FinanceSnapshot, KanbanColumn } from "../../types";
import { isCardOverdue } from "../../types";
import { ExecutiveReportModal } from "./ExecutiveReportModal";
import { DateNavigator } from "../shared/DateNavigator";
import { PulseChart } from "./PulseChart";
import { ModulesPanel } from "./ModulesPanel";
import { EuPanel } from "./EuPanel";

interface AnalyticsDashProps {
  stats: DashboardStats | null;
  modules: Module[];
  columns: KanbanColumn[];
  finance: FinanceSnapshot | null;
  selectedMonth: number;
  selectedYear: number;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  onSelectMonthYear?: (month: number, year: number) => void;
  onToggleComplete: (cardId: string) => void;
  onOpenFinances: () => void;
  onCardClick?: (cardId: string) => void;
  onGoToPipeline: (modId: string) => void;
  projects?: Project[];
  /** Abre o Pipeline filtrado por um projeto (usado pela seção do conector Eu) */
  onFilterProject?: (projectId: string) => void;
}

type AbaPainel = "resumo" | "modulos" | "pipeline" | "eu";
const ABAS: { id: AbaPainel; label: string }[] = [
  { id: "resumo", label: "Resumo" },
  { id: "modulos", label: "Módulos" },
  { id: "pipeline", label: "Tarefas" },
  { id: "eu", label: "Eu" },
];

// Helper: Calcula a diferença exata em dias
function getDaysDifference(targetDate: Date | string | null | undefined, fromDate: Date = new Date()): number | null {
  if (!targetDate) return null;
  const now = new Date(fromDate);
  now.setHours(0, 0, 0, 0);
  const target = new Date(targetDate);
  target.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - now.getTime();
  return Math.round(diffTime / (1000 * 60 * 60 * 24));
}

export function AnalyticsDash({
  stats,
  modules,
  columns,
  finance,
  selectedMonth,
  selectedYear,
  onPrevMonth,
  onNextMonth,
  onSelectMonthYear,
  onToggleComplete,
  onOpenFinances,
  onCardClick,
  onGoToPipeline,
  projects = [],
  onFilterProject,
}: AnalyticsDashProps) {
  const [showReportModal, setShowReportModal] = useState(false);
  // Aba do painel, lembrada entre visitas
  const [aba, setAba] = useState<AbaPainel>(() => {
    try {
      const v = typeof window !== "undefined" ? localStorage.getItem("pends:painelAba") : null;
      if (v && ABAS.some((a) => a.id === v)) return v as AbaPainel;
    } catch {}
    return "resumo";
  });
  const trocarAba = (a: AbaPainel) => {
    setAba(a);
    try { localStorage.setItem("pends:painelAba", a); } catch {}
  };
  const [agendaFilter, setAgendaFilter] = useState<"urgent" | "overdue" | "all">("urgent");

  // ==========================================
  // 1. DATA PREPARATION (TELEMETRIA GERAL)
  // ==========================================

  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const stageData = useMemo(
    () => columns.filter((c) => !c.isDone).map((col) => ({
      name: col.title.replace(/[^\w\s\u00C0-\u00FF]/gi, "").trim() || col.title,
      value: col.cards.filter((c) => !c.completed).length,
    })),
    [columns]
  );

  const priorityData = useMemo(() => {
    const open = columns.filter((c) => !c.isDone).flatMap((c) => c.cards).filter((c) => !c.completed);
    return ["Urgente", "Alta", "Normal", "Baixa"].map((name) => ({ name, value: open.filter((c) => c.priority === name).length }));
  }, [columns]);

  // Gráfico de Barras: Timeline de 14 Dias
  const upcomingTimelineData = useMemo(() => {
    const timelineMap: Record<number, number> = {};
    for (let i = 0; i <= 14; i++) timelineMap[i] = 0;

    columns.forEach((col) => {
      col.cards.forEach((c) => {
        if (!c.completed && !col.isDone && c.dueDate) {
          const diff = getDaysDifference(c.dueDate);
          if (diff !== null && diff >= 0 && diff <= 14) {
            timelineMap[diff] += 1;
          }
        }
      });
    });

    return Object.entries(timelineMap).map(([day, val]) => ({
      dia: day === "0" ? "Hoje" : day === "1" ? "Amanhã" : `+${day}d`,
      tarefas: val,
    }));
  }, [columns]);

  // ==========================================
  // 3. DATA PREPARATION (LISTAS INTELIGENTES)
  // ==========================================

  const allOpenCards = useMemo(() => {
    const list: (KanbanColumn["cards"][number] & { colTitle: string })[] = [];
    columns.forEach((col) => {
      if (col.isDone) return;
      col.cards.forEach((card) => {
        if (!card.completed) list.push({ ...card, colTitle: col.title });
      });
    });
    return list;
  }, [columns]);

  const urgentCards = useMemo(() => {
    return allOpenCards.filter(c => c.priority === "Urgente" || c.priority === "Alta").sort((a, b) => {
      const daysA = getDaysDifference(a.dueDate) ?? 999;
      const daysB = getDaysDifference(b.dueDate) ?? 999;
      return daysA - daysB;
    });
  }, [allOpenCards]);

  const overdueCards = useMemo(() => {
    return allOpenCards.filter(c => isCardOverdue(c.dueDate, c.completed)).sort((a, b) => {
      const daysA = getDaysDifference(a.dueDate) ?? -999;
      const daysB = getDaysDifference(b.dueDate) ?? -999;
      return daysA - daysB;
    });
  }, [allOpenCards]);

  const displayAgendaList = agendaFilter === "urgent" ? urgentCards : agendaFilter === "overdue" ? overdueCards : allOpenCards;

  // AGING RADAR: As 5 tarefas mais antigas paradas no sistema
  const agingCards = useMemo(() => {
    return [...allOpenCards]
      .map(c => ({
        ...c,
        daysOpen: Math.abs(getDaysDifference(c.createdAt) ?? 0)
      }))
      .sort((a, b) => b.daysOpen - a.daysOpen)
      .slice(0, 5);
  }, [allOpenCards]);


  if (!stats) {
    return <div className="flex-1 grid place-items-center text-sm text-slate-500">Carregando…</div>;
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-5 sm:py-10 space-y-8">
        <ExecutiveReportModal
          isOpen={showReportModal}
          onClose={() => setShowReportModal(false)}
          stats={stats}
          modules={modules}
          columns={columns}
          finance={finance}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
        />

        <header className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h1 className="text-2xl font-semibold text-white">Painel</h1>
            <div className="flex items-center gap-2 flex-wrap">
              {onPrevMonth && onNextMonth && (
                <DateNavigator
                  selectedMonth={selectedMonth}
                  selectedYear={selectedYear}
                  onPrevMonth={onPrevMonth}
                  onNextMonth={onNextMonth}
                  onSelectMonthYear={onSelectMonthYear}
                />
              )}
              <button type="button" onClick={() => setShowReportModal(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-800 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer">
                <FileText size={14} /> Relatório
              </button>
            </div>
          </div>
          <div role="tablist" aria-label="Seções do painel" className="flex gap-5 overflow-x-auto border-b border-slate-800 [scrollbar-width:none]">
            {ABAS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                aria-selected={aba === a.id}
                onClick={() => trocarAba(a.id)}
                className={`pb-2 -mb-px border-b-2 text-sm cursor-pointer ${aba === a.id ? "border-white text-white" : "border-transparent text-slate-500 hover:text-slate-200"}`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </header>

        {aba === "resumo" && (
          <>
            <Metrics
              items={finance ? [
                { label: "Entradas", value: brl(finance.income) },
                { label: "Saídas", value: brl(finance.expense), hint: finance.expenseChangePct == null ? undefined : `${finance.expenseChangePct > 0 ? "+" : ""}${finance.expenseChangePct}% sobre o mês anterior` },
                { label: "Saldo", value: brl(finance.balance), bad: finance.balance < 0 },
                { label: "A pagar", value: brl(finance.pending) },
              ] : []}
            />
            <Metrics
              items={[
                { label: "Tarefas abertas", value: String(allOpenCards.length) },
                { label: "Atrasadas", value: String(stats.overdue), bad: stats.overdue > 0 },
                { label: "Urgentes", value: String(stats.urgent) },
                { label: "Concluídas", value: `${stats.completionRate}%`, hint: `${stats.completed} de ${stats.total}${stats.archived ? ` · ${stats.archived} arquivadas` : ""}` },
              ]}
            />
            <PulseChart onOpenFinances={onOpenFinances} finance={finance} columns={columns} selectedMonth={selectedMonth} selectedYear={selectedYear} archivedByMonth={stats.archivedByMonth} />
          </>
        )}

        {aba === "modulos" && (
          <ModulesPanel
            modules={modules}
            columns={columns}
            moduleSpend={finance?.moduleSpend}
            archivedByModule={Object.fromEntries(stats.moduleMetrics.map((m) => [m.id, m.archived]))}
            onToggleComplete={onToggleComplete}
            onCardClick={onCardClick}
            onGoToPipeline={onGoToPipeline}
          />
        )}

        {aba === "eu" && <EuPanel columns={columns} projects={projects} onFilterProject={(id) => onFilterProject?.(id)} />}

        {aba === "pipeline" && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <Section title="Abertas por etapa"><Bars data={stageData} /></Section>
              <Section title="Abertas por prioridade"><Bars data={priorityData} /></Section>
            </div>

            <Section title="Vencimentos nos próximos 14 dias">
              {upcomingTimelineData.some((d) => d.tarefas > 0) ? (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={upcomingTimelineData} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
                      <CartesianGrid stroke={CHART.grid} vertical={false} />
                      <XAxis dataKey="dia" {...axisProps} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <Tooltip {...tooltipProps} />
                      <Bar dataKey="tarefas" name="Tarefas" fill={CHART.accent} radius={[3, 3, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <Empty>Nada vence nos próximos 14 dias.</Empty>}
            </Section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <Section
                title="Para fazer"
                action={
                  <div className="flex gap-1">
                    {([["urgent", "Urgentes"], ["overdue", "Atrasadas"], ["all", "Todas"]] as const).map(([id, label]) => (
                      <button key={id} type="button" onClick={() => setAgendaFilter(id)} aria-pressed={agendaFilter === id} className={`px-2 py-1 rounded-md text-xs cursor-pointer ${agendaFilter === id ? "bg-slate-800 text-white" : "text-slate-500 hover:text-white"}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/60">
                  {displayAgendaList.map((card) => {
                    const late = isCardOverdue(card.dueDate, card.completed);
                    const d = getDaysDifference(card.dueDate);
                    return (
                      <CardLine
                        key={card.id}
                        title={card.title}
                        sub={`${card.module?.title ?? "Geral"} · ${card.colTitle}`}
                        meta={d === null ? "" : late ? "vencida" : d === 0 ? "hoje" : d === 1 ? "amanhã" : `em ${d} dias`}
                        late={late}
                        icon={<Circle size={17} />}
                        onCheck={() => onToggleComplete(card.id)}
                        onOpen={() => onCardClick?.(card.id)}
                      />
                    );
                  })}
                  {displayAgendaList.length === 0 && <Empty>Nada nesta lista.</Empty>}
                </div>
              </Section>

              <Section title="Abertas há mais tempo">
                <div className="divide-y divide-slate-800/60">
                  {agingCards.map((c) => (
                    <CardLine
                      key={c.id}
                      title={c.title}
                      sub={`${c.module?.title ?? "Geral"} · ${c.colTitle}`}
                      meta={c.daysOpen === 0 ? "criada hoje" : `${c.daysOpen} dias`}
                      icon={<CheckCircle2 size={17} />}
                      onCheck={() => onToggleComplete(c.id)}
                      onOpen={() => onCardClick?.(c.id)}
                    />
                  ))}
                  {agingCards.length === 0 && <Empty>Nenhuma tarefa aberta.</Empty>}
                </div>
              </Section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-medium text-slate-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Metrics({ items }: { items: { label: string; value: string; hint?: string; bad?: boolean }[] }) {
  if (items.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 border-b border-slate-800 pb-6">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs text-slate-500">{i.label}</dt>
          <dd className={`text-2xl font-semibold truncate ${i.bad ? "text-rose-400" : "text-white"}`}>{i.value}</dd>
          {i.hint && <dd className="text-xs text-slate-600 truncate">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Bars({ data }: { data: { name: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.name} className="grid grid-cols-[9rem_1fr_2rem] items-center gap-3 text-xs">
          <span className="truncate text-slate-400" title={d.name}>{d.name}</span>
          <span className="h-2 rounded-full bg-slate-900 overflow-hidden"><span className="block h-full rounded-full bg-slate-400" style={{ width: `${(d.value / max) * 100}%` }} /></span>
          <span className="text-right text-slate-200">{d.value}</span>
        </li>
      ))}
    </ul>
  );
}

function CardLine({ title, sub, meta, late, icon, onCheck, onOpen }: {
  title: string; sub: string; meta: string; late?: boolean; icon: React.ReactNode; onCheck: () => void; onOpen: () => void;
}) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <button type="button" onClick={onCheck} className="shrink-0 text-slate-600 hover:text-emerald-400 cursor-pointer" title="Concluir" aria-label="Concluir">{icon}</button>
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left cursor-pointer">
        <span className="block text-sm text-slate-100 truncate">{title}</span>
        <span className="block text-xs text-slate-500 truncate">{sub}</span>
      </button>
      <span className={`shrink-0 text-xs ${late ? "text-rose-400" : "text-slate-500"}`}>{meta}</span>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-slate-500">{children}</p>;
}
