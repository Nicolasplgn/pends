"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Module } from "@prisma/client";
import {
  CheckCircle2, Circle, Plus, Loader2, ChevronRight, Undo2,
} from "lucide-react";
import { getTodayOverview, toggleCardCompletion, toggleTransactionPaid } from "../../actions";
import type { FinanceTx, TodayOverview } from "../../types";
import { MONTH_NAMES, PAY_METHOD_LABEL } from "../../types";
import { brl, daysUntil, fmtDate } from "../finances/format";

/** Valor redondo para os quadros (cabe no celular): R$ 980 · R$ 1.250 */
const brlRound = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
import { TransactionModal, type TxModalDefaults } from "../finances/modals/TransactionModal";
import { ClickupPanel } from "./ClickupPanel";

type Kind = "pay" | "receive" | "task";
type Filter = "all" | Kind;

interface Item {
  key: string;
  kind: Kind;
  id: string;
  title: string;
  sub: string;
  color: string;
  due: Date;
  days: number;
  amount?: number;
  priority?: string;
  tx?: FinanceTx;
}

interface Props {
  modules: Module[];
  onOpenCard: (cardId: string) => void;
  onNewCard: () => void;
  onGoTo: (tab: "kanban" | "finances") => void;
  /** Recarrega o resto do app quando um card muda */
  onExternalChange: () => void;
  /** Muda quando algo fora desta tela mudou (ex.: card editado) */
  refreshKey?: number;
}

const BUCKETS: { id: string; label: string; test: (d: number) => boolean; tone: string }[] = [
  { id: "late", label: "Atrasado", test: (d) => d < 0, tone: "text-rose-400" },
  { id: "today", label: "Hoje", test: (d) => d === 0, tone: "text-amber-300" },
  { id: "tomorrow", label: "Amanhã", test: (d) => d === 1, tone: "text-slate-300" },
  { id: "week", label: "Esta semana", test: (d) => d >= 2 && d <= 7, tone: "text-slate-300" },
  { id: "later", label: "Mais pra frente", test: (d) => d > 7, tone: "text-slate-500" },
];


export function TodayView({ modules, onOpenCard, onNewCard, onGoTo, onExternalChange, refreshKey }: Props) {
  const [data, setData] = useState<TodayOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<Item | null>(null);
  const [txModal, setTxModal] = useState<{ open: boolean; tx: FinanceTx | null; defaults?: TxModalDefaults }>({ open: false, tx: null });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getTodayOverview());
      setHidden(new Set());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(t);
  }, [undo]);

  const colorOf = useMemo(() => {
    const map = new Map(modules.map((m) => [m.title, m.color]));
    return (cat: string) => map.get(cat) ?? "#64748b";
  }, [modules]);

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const list: Item[] = [];
    for (const t of data.bills) {
      const d = daysUntil(t.dueDate);
      // Contas: atrasadas + até 30 dias
      list.push({
        key: `tx-${t.id}`, kind: "pay", id: t.id, title: t.description,
        sub: `${PAY_METHOD_LABEL[t.paymentMethod] ?? t.paymentMethod} · ${t.category}`,
        color: colorOf(t.category), due: new Date(t.dueDate), days: d, amount: t.amount, tx: t,
      });
    }
    for (const t of data.incomes) {
      list.push({
        key: `tx-${t.id}`, kind: "receive", id: t.id, title: t.description,
        sub: `${PAY_METHOD_LABEL[t.paymentMethod] ?? t.paymentMethod} · ${t.category}`,
        color: colorOf(t.category), due: new Date(t.dueDate), days: daysUntil(t.dueDate), amount: t.amount, tx: t,
      });
    }
    for (const c of data.cards) {
      list.push({
        key: `card-${c.id}`, kind: "task", id: c.id, title: c.title,
        sub: `${c.project?.title ?? c.module?.title ?? "Geral"} · ${c.column.title}${c.assignee ? ` · com ${c.assignee}` : ""}`,
        color: c.project?.color ?? c.module?.color ?? "#64748b",
        due: new Date(c.dueDate!), days: daysUntil(c.dueDate!), priority: c.priority,
      });
    }
    // Ordem: data, depois contas antes de tarefas
    const order: Record<Kind, number> = { pay: 0, receive: 1, task: 2 };
    return list.sort((a, b) => a.days - b.days || order[a.kind] - order[b.kind]);
  }, [data, colorOf]);

  const visible = items.filter((i) => !hidden.has(i.key));

  // Resumos dos 3 quadros: contas/tarefas atrasadas + próximos 7 dias; entradas dos próximos 30
  const sums = useMemo(() => {
    const soon = (i: Item) => i.days <= 7;
    const pay = visible.filter((i) => i.kind === "pay" && soon(i));
    const recv = visible.filter((i) => i.kind === "receive");
    const task = visible.filter((i) => i.kind === "task" && soon(i));
    return {
      payTotal: pay.reduce((s, i) => s + (i.amount ?? 0), 0),
      payCount: pay.length,
      payLate: pay.filter((i) => i.days < 0).length,
      recvTotal: recv.reduce((s, i) => s + (i.amount ?? 0), 0),
      recvCount: recv.length,
      taskCount: task.length,
      taskToday: task.filter((i) => i.days <= 0).length,
    };
  }, [visible]);

  const filtered = visible.filter((i) => filter === "all" || i.kind === filter);

  async function complete(item: Item) {
    setHidden((h) => new Set(h).add(item.key));
    setUndo(item);
    if (item.kind === "task") {
      await toggleCardCompletion(item.id);
      onExternalChange();
    } else {
      await toggleTransactionPaid(item.id);
      if (item.tx?.card) onExternalChange();
    }
  }

  async function undoLast() {
    if (!undo) return;
    const item = undo;
    setUndo(null);
    if (item.kind === "task") {
      await toggleCardCompletion(item.id);
      onExternalChange();
    } else await toggleTransactionPaid(item.id);
    await load();
  }

  function open(item: Item) {
    if (item.kind === "task") onOpenCard(item.id);
    else if (item.tx) setTxModal({ open: true, tx: item.tx });
  }

  const now = new Date();
  const m = data?.month;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-5 sm:py-10 space-y-6">
        <header className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl font-semibold text-white flex items-center gap-2">
              Hoje
              {loading && <Loader2 size={16} className="animate-spin text-slate-500" />}
            </h1>
            <p className="text-sm text-slate-500 first-letter:uppercase">
              {now.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}
            </p>
          </div>
          <div className="flex gap-2">
            <Quick onClick={() => setTxModal({ open: true, tx: null, defaults: { type: "EXPENSE" } })} label="Conta" />
            <Quick onClick={() => setTxModal({ open: true, tx: null, defaults: { type: "INCOME" } })} label="Entrada" />
            <Quick onClick={onNewCard} label="Tarefa" />
          </div>
        </header>

        {/* RESUMO (cada número filtra a lista) */}
        <div className="grid grid-cols-3 border-y border-slate-800 py-1">
          <Stat
            active={filter === "pay"}
            onClick={() => setFilter((f) => (f === "pay" ? "all" : "pay"))}
            label="A pagar"
            value={brlRound(sums.payTotal)}
            hint={sums.payLate > 0 ? `${sums.payLate} atrasada${sums.payLate > 1 ? "s" : ""}` : "em 7 dias"}
            alert={sums.payLate > 0}
          />
          <Stat
            active={filter === "receive"}
            onClick={() => setFilter((f) => (f === "receive" ? "all" : "receive"))}
            label="A receber"
            value={brlRound(sums.recvTotal)}
            hint={sums.recvCount ? `${sums.recvCount} previsto${sums.recvCount > 1 ? "s" : ""}` : "nada previsto"}
          />
          <Stat
            active={filter === "task"}
            onClick={() => setFilter((f) => (f === "task" ? "all" : "task"))}
            label="Tarefas"
            value={String(sums.taskCount)}
            hint={sums.taskToday ? `${sums.taskToday} para hoje` : "em 7 dias"}
          />
        </div>

        {m && (
          <button type="button" onClick={() => onGoTo("finances")} className="w-full flex items-center justify-between gap-3 flex-wrap text-sm text-slate-500 hover:text-slate-300 cursor-pointer">
            <span>{MONTH_NAMES[m.month]}: recebido {brlRound(m.incomeReceived)} de {brlRound(m.income)} · pago {brlRound(m.expensePaid)} de {brlRound(m.expense)}</span>
            <span className={m.balance >= 0 ? "text-slate-300" : "text-rose-400"}>sobra {brl(m.balance)}</span>
          </button>
        )}

        {/* LISTA ÚNICA POR DATA */}
        {data && filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {filter === "all" ? "Nada vencendo nos próximos dias." : "Nada nesse filtro."}
          </p>
        ) : (
          <div className="space-y-6">
            {BUCKETS.map((b) => {
              const list = filtered.filter((i) => b.test(i.days));
              if (list.length === 0) return null;
              const money = list.reduce((s, i) => s + (i.kind === "pay" ? -(i.amount ?? 0) : i.kind === "receive" ? i.amount ?? 0 : 0), 0);
              return (
                <section key={b.id}>
                  <h2 className="flex items-center justify-between pb-1 border-b border-slate-800 text-xs font-medium">
                    <span className={b.tone}>{b.label} <span className="text-slate-600">{list.length}</span></span>
                    {money !== 0 && <span className="text-slate-500">{money < 0 ? "−" : "+"} {brl(Math.abs(money))}</span>}
                  </h2>
                  <div className="divide-y divide-slate-800/60">
                    {list.map((i) => (
                      <Row key={i.key} item={i} onCheck={() => void complete(i)} onOpen={() => open(i)} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <button type="button" onClick={() => onGoTo("kanban")} className="flex items-center gap-1 text-xs text-slate-500 hover:text-white cursor-pointer">
          Ver todas as tarefas <ChevronRight size={12} />
        </button>

        <ClickupPanel onChanged={() => { onExternalChange(); void load(); }} />
      </div>

      <TransactionModal
        isOpen={txModal.open}
        onClose={() => setTxModal({ open: false, tx: null })}
        onSaved={() => void load()}
        initialData={txModal.tx}
        defaults={txModal.defaults}
        modules={modules}
      />

      {undo && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-70 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white shadow-xl">
          <span className="truncate max-w-48">
            {undo.kind === "task" ? "Concluída" : undo.kind === "receive" ? "Recebido" : "Pago"}: {undo.title}
          </span>
          <button onClick={() => void undoLast()} className="flex items-center gap-1 text-blue-300 font-semibold cursor-pointer">
            <Undo2 size={13} /> desfazer
          </button>
        </div>
      )}
    </div>
  );
}

function Stat({
  label, value, hint, active, onClick, alert,
}: {
  label: string; value: string; hint: string; active: boolean; onClick: () => void; alert?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`text-left min-w-0 px-3 py-2 rounded-lg cursor-pointer ${active ? "bg-slate-800" : "hover:bg-slate-900"}`}
    >
      <span className="block text-xs text-slate-500">{label}</span>
      <span className="block text-lg sm:text-2xl font-semibold text-white truncate" title={value}>{value}</span>
      <span className={`block text-xs truncate ${alert ? "text-rose-400" : "text-slate-600"}`}>{hint}</span>
    </button>
  );
}

function Quick({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-800 text-xs text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
    >
      <Plus size={13} /> {label}
    </button>
  );
}

function Row({ item, onCheck, onOpen }: { item: Item; onCheck: () => void; onOpen: () => void }) {
  const late = item.days < 0;
  const when =
    item.days < -1 ? `${Math.abs(item.days)} dias atrás` : item.days === -1 ? "ontem" : item.days === 0 ? "hoje" : item.days === 1 ? "amanhã" : fmtDate(item.due);
  const checkLabel = item.kind === "task" ? "Concluir" : item.kind === "receive" ? "Marcar como recebido" : "Marcar como pago";

  return (
    <div className="flex items-center gap-3 px-1 py-2.5 hover:bg-slate-900/60">
      <button type="button" onClick={onCheck} className="shrink-0 p-1 -m-1 cursor-pointer group" title={checkLabel} aria-label={checkLabel}>
        <Circle size={22} className={`group-hover:hidden ${late ? "text-rose-400" : "text-slate-600"}`} />
        <CheckCircle2 size={22} className="hidden group-hover:block text-emerald-400" />
      </button>

      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left cursor-pointer">
        <span className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
          <span className="text-sm text-slate-100 truncate">{item.title}</span>
        </span>
        <span className="block text-xs text-slate-500 truncate pl-3.5">{item.sub}</span>
      </button>

      <div className="text-right shrink-0">
        {item.kind === "task" ? (
          <span
            className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
              item.priority === "Urgente" ? "bg-red-500/20 text-red-300" : item.priority === "Alta" ? "bg-amber-500/20 text-amber-300" : "bg-slate-800 text-slate-400"
            }`}
          >
            {item.priority}
          </span>
        ) : (
          <span className={`text-sm font-semibold ${item.kind === "receive" ? "text-emerald-400" : "text-slate-100"}`}>
            {item.kind === "receive" ? "+" : "−"} {brl(item.amount ?? 0)}
          </span>
        )}
        <span className={`block text-[11px] ${late ? "text-rose-400 font-semibold" : "text-slate-500"}`}>{when}</span>
      </div>
    </div>
  );
}
