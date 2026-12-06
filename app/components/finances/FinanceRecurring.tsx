"use client";

import { useState } from "react";

import { Plus, Repeat, Pencil, Trash2, Power, Send, CheckCircle2, Clock, Zap, Hand } from "lucide-react";
import type { FinanceRecurring as Recurring } from "../../types";
import { MONTH_NAMES, PAY_METHOD_LABEL } from "../../types";
import { brl } from "./format";
import { EmptyState, IconBtn, MethodIcon, Panel } from "./ui";

interface Props {
  recurring: Recurring[];
  year: number;
  month: number;
  onCreate: () => void;
  onEdit: (r: Recurring) => void;
  onDelete: (r: Recurring) => void;
  onToggleActive: (r: Recurring) => void;
  onLaunch: (ids?: string[], target?: { year: number; month: number }) => void;
}

const SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Meses para escolher onde lançar: 2 antes até 9 depois do mês visto. */
function monthOptions(year: number, month: number) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(year, month - 2 + i, 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: `${SHORT[d.getMonth()]}/${String(d.getFullYear()).slice(2)}` };
  });
}

const parseKey = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month: m };
};

function MonthSelect({ value, onChange, options, label }: {
  value: string; onChange: (v: string) => void; options: { key: string; label: string }[]; label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="bg-[#050811] border border-slate-700 rounded-md px-1.5 py-1 text-[11px] font-mono text-slate-200 cursor-pointer outline-none focus:border-sky-500"
    >
      {options.map((o) => (
        <option key={o.key} value={o.key}>{o.label}</option>
      ))}
    </select>
  );
}

export function FinanceRecurring({ recurring, year, month, onCreate, onEdit, onDelete, onToggleActive, onLaunch }: Props) {
  const active = recurring.filter((r) => r.active);
  const fixedExpense = active.filter((r) => r.type !== "INCOME").reduce((s, r) => s + (r.amount || 0), 0);
  const fixedIncome = active.filter((r) => r.type === "INCOME").reduce((s, r) => s + (r.amount || 0), 0);
  const pending = active.filter((r) => r.amount && !r.launchedTxId);
  const viewKey = `${year}-${month}`;
  const options = monthOptions(year, month);
  // Mês escolhido no topo (para todas) e em cada conta; começa no mês que está sendo visto
  const [allMonth, setAllMonth] = useState<{ base: string; key: string }>({ base: viewKey, key: viewKey });
  const [rowMonth, setRowMonth] = useState<Record<string, string>>({});
  const allKey = allMonth.base === viewKey ? allMonth.key : viewKey;
  // Sem escolha: o mês visto, ou o seguinte se ela já foi lançada no mês visto
  const nextKey = options[3].key;
  const rowKey = (r: Recurring) =>
    rowMonth[r.id] && options.some((o) => o.key === rowMonth[r.id]) ? rowMonth[r.id] : r.launchedTxId ? nextKey : viewKey;
  // A automática ainda vai entrar sozinha para este mês? (no cartão, a cobrança dessa fatura)
  const [nowMs] = useState(() => Date.now());
  const autoStillComing = (r: Recurring) => r.autoLaunch && new Date(r.autoDate).getTime() > nowMs;
  const ddmm = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat label="Despesas fixas / mês" value={brl(fixedExpense)} tone="text-rose-400" />
        <Stat label="Receitas fixas / mês" value={brl(fixedIncome)} tone="text-emerald-400" />
        <Stat
          label="Sobra das fixas"
          value={brl(fixedIncome - fixedExpense)}
          tone={fixedIncome - fixedExpense >= 0 ? "text-blue-300" : "text-rose-300"}
        />
      </div>

      <Panel
        title="Contas fixas"
        icon={<Repeat size={14} className="text-sky-400" />}
        right={
          <div className="flex items-center gap-2">
            {active.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="hidden sm:inline text-[10px] font-mono text-slate-400 uppercase">Lançar todas em</span>
                <MonthSelect
                  label="Mês para lançar todas as contas fixas"
                  value={allKey}
                  onChange={(key) => setAllMonth({ base: viewKey, key })}
                  options={options}
                />
                <button
                  type="button"
                  onClick={() => onLaunch(undefined, parseKey(allKey))}
                  title={allKey === viewKey ? `${pending.length} ainda sem lançamento em ${MONTH_NAMES[month]}` : undefined}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/40 text-sky-300 text-[11px] font-bold hover:bg-sky-500/10 cursor-pointer"
                >
                  <Send size={12} /> Lançar
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onCreate}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold hover:bg-slate-700 cursor-pointer"
            >
              <Plus size={12} /> Nova
            </button>
          </div>
        }
      >
        {recurring.length === 0 ? (
          <EmptyState>
            Cadastre aluguel, internet, assinaturas, salário...<br />
            Escolha se cada uma entra sozinha no dia ou se você lança no mês que quiser.
          </EmptyState>
        ) : (
          <div className="space-y-1">
            {recurring.map((r) => (
              <div
                key={r.id}
                className={`group flex items-center gap-3 px-2.5 py-2 rounded-xl border border-transparent hover:border-slate-800 hover:bg-[#050811] ${
                  r.active ? "" : "opacity-45"
                }`}
              >
                <div className="w-9 text-center shrink-0">
                  <p className="text-[9px] text-slate-500 font-mono uppercase">dia</p>
                  <p className="text-sm font-bold text-white font-mono">{r.dueDay ?? "—"}</p>
                </div>
                <span className="w-1 self-stretch rounded-full shrink-0" style={{ backgroundColor: r.module?.color ?? "#64748b" }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-slate-100 truncate">{r.title}</p>
                  <p className="flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                    <span className="flex items-center gap-1"><MethodIcon method={r.paymentMethod} /> {r.creditCardName ?? PAY_METHOD_LABEL[r.paymentMethod]}</span>
                    <span>{r.module?.title ?? "Sem módulo"}</span>
                    {r.autoLaunch ? (
                      <span className="flex items-center gap-0.5 text-violet-300" title="Entra sozinha no dia do vencimento">
                        <Zap size={10} /> automática
                      </span>
                    ) : (
                      <span className="flex items-center gap-0.5" title="Só entra quando você lançar">
                        <Hand size={10} /> eu lanço
                      </span>
                    )}
                    {!r.active && <span className="text-slate-400">pausada</span>}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p className={`text-[13px] font-bold font-mono ${r.type === "INCOME" ? "text-emerald-400" : "text-slate-100"}`}>
                    {r.type === "INCOME" ? "+" : "−"} {brl(r.amount ?? 0)}
                  </p>
                  {r.active ? (
                    <div className="flex flex-col items-end">
                      {r.launchedTxId ? (
                        <p className={`flex items-center justify-end gap-1 text-[10px] font-mono ${r.launchedPaid ? "text-emerald-500" : "text-amber-400"}`}>
                          {r.launchedPaid ? <CheckCircle2 size={10} /> : <Clock size={10} />}
                          {r.launchedPaid ? "paga no mês" : "lançada, em aberto"}
                        </p>
                      ) : autoStillComing(r) && (
                        <p className="text-[10px] font-mono text-violet-300" title="Se você não lançar antes, entra sozinha nesse dia">
                          entra sozinha em {ddmm(r.autoDate)}{r.creditCardId ? " (cobrança)" : ""}
                        </p>
                      )}
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <MonthSelect
                          label={`Mês para lançar ${r.title}`}
                          value={rowKey(r)}
                          onChange={(key) => setRowMonth((cur) => ({ ...cur, [r.id]: key }))}
                          options={options}
                        />
                        <button
                          type="button"
                          onClick={() => onLaunch([r.id], parseKey(rowKey(r)))}
                          className="px-2 py-1 rounded-md bg-sky-500/15 border border-sky-500/40 text-[11px] font-bold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                        >
                          Lançar
                        </button>
                      </div>
                    </div>
                  ) : r.launchedTxId ? (
                    <p className={`flex items-center justify-end gap-1 text-[10px] font-mono ${r.launchedPaid ? "text-emerald-500" : "text-amber-400"}`}>
                      {r.launchedPaid ? <CheckCircle2 size={10} /> : <Clock size={10} />}
                      {r.launchedPaid ? "paga no mês" : "lançada, em aberto"}
                    </p>
                  ) : (
                    <p className="text-[10px] font-mono text-slate-600">—</p>
                  )}
                </div>

                <div className="flex items-center shrink-0 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity -mr-1">
                  <IconBtn title={r.active ? "Pausar" : "Reativar"} onClick={() => onToggleActive(r)}>
                    <Power size={13} />
                  </IconBtn>
                  <IconBtn title="Editar" onClick={() => onEdit(r)}>
                    <Pencil size={13} />
                  </IconBtn>
                  <IconBtn title="Excluir" danger onClick={() => onDelete(r)}>
                    <Trash2 size={13} />
                  </IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0a0f1d] p-4">
      <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold font-mono">{label}</p>
      <p className={`text-xl font-bold font-mono mt-1 ${tone}`}>{value}</p>
    </div>
  );
}
