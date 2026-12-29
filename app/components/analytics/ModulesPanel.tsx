"use client";

// Aba "Módulos" do Painel: o que precisa de atenção agora e um card por módulo de vida.
// Cada pendência aparece uma vez só (na lista de atenção OU no card do módulo).

import { useMemo, useState } from "react";
import type { Module } from "@prisma/client";
import { ArrowUpRight, CheckCircle2, Circle, Wallet } from "lucide-react";
import type { KanbanCardData, KanbanColumn } from "../../types";
import { isCardOverdue } from "../../types";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART, axisProps, tooltipProps, shortMoney } from "../shared/chart";
import { daysUntil } from "../finances/format";

interface ModulesPanelProps {
  modules: Module[];
  columns: KanbanColumn[];
  moduleSpend?: Record<string, { spent: number; budget: number | null }>;
  /** Concluídas que já estão no Arquivo de concluídos, por módulo. */
  archivedByModule?: Record<string, number>;
  onToggleComplete: (cardId: string) => void;
  onCardClick?: (cardId: string) => void;
  onGoToPipeline: (modId: string) => void;
}

type Item = KanbanCardData & { etapa: string; dias: number | null; atrasada: boolean; critica: boolean };

const ICEBOX = /gelo|icebox|radar|espera|sem pressa/i;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const PESO: Record<string, number> = { Urgente: 0, Alta: 1, Normal: 2, Baixa: 3 };

/** Atrasadas primeiro, depois por prazo, depois por prioridade. */
function ordenar(a: Item, b: Item) {
  if (a.atrasada !== b.atrasada) return a.atrasada ? -1 : 1;
  const da = a.dias ?? 999;
  const db = b.dias ?? 999;
  if (da !== db) return da - db;
  return (PESO[a.priority] ?? 2) - (PESO[b.priority] ?? 2);
}

function Prazo({ i }: { i: Item }) {
  if (i.dias === null) return null;
  const txt = i.atrasada ? `${Math.abs(i.dias)}d atrasada` : i.dias === 0 ? "hoje" : i.dias === 1 ? "amanhã" : i.dias <= 6 ? `em ${i.dias}d` : new Date(i.dueDate!).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  const cls = i.atrasada ? "text-rose-300 bg-rose-500/15" : i.dias <= 1 ? "text-amber-300 bg-amber-500/15" : "text-slate-400 bg-slate-800";
  return <span className={`shrink-0 text-[11px] px-1.5 py-0.5 rounded ${cls}`}>{txt}</span>;
}

function Linha({ i, cor, modulo, onToggle, onOpen }: { i: Item; cor?: string; modulo?: string; onToggle: () => void; onOpen?: () => void }) {
  return (
    <li className="group flex items-center gap-2.5 py-1.5">
      <button type="button" onClick={onToggle} className="shrink-0 text-slate-500 hover:text-emerald-400 cursor-pointer" title="Concluir" aria-label="Concluir">
        <Circle size={15} className={i.atrasada ? "text-rose-400" : ""} />
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left cursor-pointer">
        <span className="flex items-center gap-1.5">
          {i.critica && <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${i.priority === "Urgente" ? "bg-rose-500" : "bg-amber-500"}`} title={i.priority} />}
          <span className="truncate text-[13px] text-slate-100 group-hover:text-white">{i.title}</span>
        </span>
        <span className="block text-[11px] text-slate-500 truncate">
          {modulo && <span style={{ color: cor }}>{modulo} · </span>}
          {i.etapa}
          {i.assignee ? ` · com ${i.assignee}` : ""}
        </span>
      </button>
      <Prazo i={i} />
    </li>
  );
}

export function ModulesPanel({ modules, columns, moduleSpend, archivedByModule, onToggleComplete, onCardClick, onGoToPipeline }: ModulesPanelProps) {
  const [verTodas, setVerTodas] = useState(false);

  const { abertas, porModulo, feitasPorModulo } = useMemo(() => {
    const abertas: Item[] = [];
    const feitasPorModulo = new Map<string, number>();
    for (const col of columns) {
      for (const c of col.cards) {
        const feita = c.completed || col.isDone;
        if (feita) {
          if (c.moduleId) feitasPorModulo.set(c.moduleId, (feitasPorModulo.get(c.moduleId) ?? 0) + 1);
          continue;
        }
        const dias = c.dueDate ? daysUntil(c.dueDate) : null;
        abertas.push({
          ...c,
          etapa: col.title,
          dias,
          atrasada: isCardOverdue(c.dueDate),
          critica: c.priority === "Urgente" || c.priority === "Alta",
          // pendências no gelo não pedem atenção
          ...(ICEBOX.test(col.title) ? { critica: false } : {}),
        });
      }
    }
    abertas.sort(ordenar);
    const porModulo = new Map<string, Item[]>();
    for (const i of abertas) {
      const k = i.moduleId ?? "__sem";
      porModulo.set(k, [...(porModulo.get(k) ?? []), i]);
    }
    return { abertas, porModulo, feitasPorModulo };
  }, [columns]);

  // Atenção: atrasadas, vencendo em até 2 dias, ou urgentes/altas fora do gelo
  const atencao = abertas.filter((i) => !ICEBOX.test(i.etapa) && (i.atrasada || (i.dias !== null && i.dias <= 2) || i.critica));
  const idsAtencao = new Set(atencao.map((i) => i.id));
  const mostrarAtencao = verTodas ? atencao : atencao.slice(0, 6);
  const modPorId = new Map(modules.map((m) => [m.id, m]));

  const gastos = modules.map((m) => ({ name: m.title, gasto: moduleSpend?.[m.id]?.spent ?? 0, cor: m.color }));

  return (
    <div className="space-y-4">
      {/* PRECISA DE ATENÇÃO */}
      {atencao.length > 0 && <section className="bg-[#161618] border border-slate-800/90 rounded-xl p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-white">Precisa de atenção</h3>
          <span className="text-[11px] text-slate-500">atrasadas, vencendo em até 2 dias e urgentes</span>
        </div>
          <>
            <ul className="divide-y divide-slate-800/70">
              {mostrarAtencao.map((i) => {
                const m = i.moduleId ? modPorId.get(i.moduleId) : undefined;
                return (
                  <Linha
                    key={i.id}
                    i={i}
                    cor={m?.color}
                    modulo={m?.title ?? "Sem módulo"}
                    onToggle={() => onToggleComplete(i.id)}
                    onOpen={() => onCardClick?.(i.id)}
                  />
                );
              })}
            </ul>
            {atencao.length > 6 && (
              <button type="button" onClick={() => setVerTodas((v) => !v)} className="mt-1 text-[11px] text-blue-300 hover:underline cursor-pointer">
                {verTodas ? "mostrar menos" : `mostrar todas (${atencao.length})`}
              </button>
            )}
          </>
      </section>}

      {/* UM CARD POR MÓDULO */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {modules.map((m) => {
          const lista = porModulo.get(m.id) ?? [];
          const feitas = (feitasPorModulo.get(m.id) ?? 0) + (archivedByModule?.[m.id] ?? 0);
          const total = lista.length + feitas;
          const pct = total ? Math.round((feitas / total) * 100) : 0;
          const atrasadas = lista.filter((i) => i.atrasada).length;
          const semana = lista.filter((i) => i.dias !== null && i.dias >= 0 && i.dias <= 7).length;
          // As da lista de atenção não se repetem aqui
          const resto = lista.filter((i) => !idsAtencao.has(i.id));
          const gasto = moduleSpend?.[m.id];
          return (
            <section key={m.id} className="bg-[#161618] border border-slate-800/90 rounded-xl p-4 min-w-0 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="truncate">{m.title}</span>
                </h3>
                {total > 0 && <span className="text-[11px] text-slate-400 shrink-0">{pct}% feito</span>}
              </div>
              <div className="h-1.5 rounded-full bg-slate-900 overflow-hidden mt-2">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: m.color }} />
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                <b className="text-slate-200">{lista.length}</b> abertas
                {atrasadas > 0 && <> · <b className="text-rose-300">{atrasadas}</b> atrasadas</>}
                {semana > 0 && <> · <b className="text-amber-300">{semana}</b> nesta semana</>}
                {" "}· {feitas} feitas
              </p>
              {gasto && (gasto.spent > 0 || gasto.budget) ? (
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Wallet size={12} className="text-slate-500" />
                  gasto no mês: <b className={gasto.budget && gasto.spent > gasto.budget ? "text-rose-300" : "text-slate-200"}>{brl(gasto.spent)}</b>
                  {gasto.budget ? <span className="text-slate-500">de {brl(gasto.budget)}</span> : null}
                </p>
              ) : null}

              {lista.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><CheckCircle2 size={14} /> {total > 0 ? "Tudo em dia." : "Sem tarefas, só gastos."}</p>
              ) : resto.length > 0 ? (
                <ul className="mt-2 divide-y divide-slate-800/60">
                  {resto.slice(0, 4).map((i) => (
                    <Linha key={i.id} i={i} onToggle={() => onToggleComplete(i.id)} onOpen={() => onCardClick?.(i.id)} />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-[11px] text-slate-500">As abertas deste módulo estão em &ldquo;Precisa de atenção&rdquo;.</p>
              )}

              {total > 0 && (
              <button
                type="button"
                onClick={() => onGoToPipeline(m.id)}
                className="mt-auto pt-3 self-start inline-flex items-center gap-1 text-[11px] text-blue-300 hover:underline cursor-pointer"
              >
                {lista.length > 0 ? `Ver as ${lista.length} no quadro` : "Abrir no quadro"} <ArrowUpRight size={12} />
              </button>
              )}
            </section>
          );
        })}
      </div>

      {/* GASTO DO MÊS */}
      <section className="bg-[#161618] border border-slate-800 rounded-xl p-4 sm:p-5">
        <h3 className="text-sm font-medium text-slate-200 mb-3">Gasto no mês por módulo</h3>
        {gastos.some((g) => g.gasto > 0) ? (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gastos} margin={{ top: 4, right: 0, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="name" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={shortMoney} />
                <Tooltip {...tooltipProps} formatter={(v) => brl(Number(v))} />
                <Bar dataKey="gasto" name="Gasto" radius={[4, 4, 0, 0]} maxBarSize={56}>
                  {gastos.map((g) => <Cell key={g.name} fill={g.cor} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">Sem gastos neste mês.</p>
        )}
      </section>
    </div>
  );
}
