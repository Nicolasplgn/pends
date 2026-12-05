"use client";

import { useEffect, useState } from "react";
import type { Module } from "@prisma/client";
import { X, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { createRecurringTask, launchRecurringForMonth, listCreditCards, updateRecurringTask } from "@/app/actions";
import type { FinanceRecurring, PayMethod, TxType } from "../../../types";
import { PAY_METHOD_LABEL, metodosDoTipo } from "../../../types";
import { moneyToInput, parseMoney } from "../format";
import { MethodIcon } from "../ui";

interface RecurringModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  initialData?: FinanceRecurring | null;
  modules: Module[];
}

const inputCls =
  "w-full bg-[#050811] border border-slate-800 rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-blue-500";
const labelCls = "text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1";

export function RecurringModal({ isOpen, onClose, onSaved, initialData, modules }: RecurringModalProps) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TxType>("EXPENSE");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("10");
  const [moduleId, setModuleId] = useState("");
  const [method, setMethod] = useState<PayMethod>("BOLETO");
  const [cards, setCards] = useState<{ id: string; name: string }[]>([]);
  const [creditCardId, setCreditCardId] = useState("");
  const [launchNow, setLaunchNow] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setTitle(initialData?.title ?? "");
    setType(initialData?.type ?? "EXPENSE");
    setAmount(moneyToInput(initialData?.amount));
    setDueDay(String(initialData?.dueDay ?? 10));
    setModuleId(initialData?.moduleId ?? modules[0]?.id ?? "");
    setMethod((initialData?.paymentMethod as PayMethod) ?? "BOLETO");
    setCreditCardId(initialData?.creditCardId ?? "");
    setLaunchNow(false);
  }, [isOpen, initialData, modules]);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    listCreditCards()
      .then((list) => { if (alive) setCards(list.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [isOpen]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseMoney(amount);
    if (!title.trim()) return setError("Dá um nome pra conta.");
    if (!(value > 0)) return setError("Informe o valor mensal.");
    setSaving(true);
    try {
      const payload = {
        title,
        amount: value,
        dueDay: Number(dueDay) || null,
        moduleId: moduleId || null,
        type,
        paymentMethod: method,
        creditCardId: method === "CREDIT_CARD" ? creditCardId || null : null,
      };
      if (initialData) await updateRecurringTask(initialData.id, payload);
      else {
        const created = await createRecurringTask(payload);
        if (launchNow) {
          const now = new Date();
          await launchRecurringForMonth(now.getFullYear(), now.getMonth(), [created.id]);
        }
      }
      onSaved(initialData ? "Conta fixa atualizada" : launchNow ? "Conta fixa criada e lançada" : "Conta fixa criada");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-800 bg-[#0a0f1d] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
            {initialData ? "Editar conta fixa" : "Nova conta fixa"}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer" aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["EXPENSE", "INCOME"] as TxType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => { setType(t); if (!metodosDoTipo(t).includes(method)) setMethod("PIX"); }}
                className={`flex items-center justify-center gap-2 py-2 rounded-xl border text-xs font-bold font-mono cursor-pointer ${
                  type === t
                    ? t === "INCOME"
                      ? "bg-emerald-500/10 border-emerald-500/50 text-emerald-400"
                      : "bg-rose-500/10 border-rose-500/50 text-rose-400"
                    : "border-slate-800 text-slate-500"
                }`}
              >
                {t === "INCOME" ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                {t === "INCOME" ? "Receita fixa" : "Despesa fixa"}
              </button>
            ))}
          </div>

          <div>
            <label className={labelCls}>Nome</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Aluguel, internet, salário..." className={inputCls} autoFocus />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Valor mensal</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm">R$</span>
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className={`${inputCls} pl-9 font-mono font-bold`} />
              </div>
            </div>
            <div>
              <label className={labelCls}>{type === "INCOME" ? "Dia do recebimento" : "Dia do vencimento"}</label>
              <input type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Módulo</label>
              <select value={moduleId} onChange={(e) => setModuleId(e.target.value)} className={inputCls}>
                <option value="">Sem módulo</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>{type === "INCOME" ? "Recebimento" : "Pagamento"}</label>
              <div className="flex items-center gap-2">
                <MethodIcon method={method} size={14} />
                <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} className={inputCls}>
                  {metodosDoTipo(type).map((k) => (
                    <option key={k} value={k}>{PAY_METHOD_LABEL[k]}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {method === "CREDIT_CARD" && (
            <div>
              <label className={labelCls}>Cartão</label>
              <select value={creditCardId} onChange={(e) => setCreditCardId(e.target.value)} className={inputCls}>
                <option value="">Nenhum (lanço à mão)</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {creditCardId
                  ? "No dia, a cobrança entra sozinha nesse cartão. Dá para lançar antes, sem esperar."
                  : "Escolha o cartão para a cobrança entrar sozinha todo mês."}
              </p>
            </div>
          )}

          {!initialData && (
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#050811] px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={launchNow}
                onChange={(e) => setLaunchNow(e.target.checked)}
                className="mt-0.5 accent-sky-500"
              />
              <span>
                <span className="block text-xs font-semibold text-slate-200">Lançar agora neste mês</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  {method === "CREDIT_CARD" && creditCardId
                    ? "Entra no cartão hoje, na fatura certa. Sem isso, espera o dia do vencimento."
                    : "Cria o lançamento deste mês agora. Sem isso, fica só cadastrada até você lançar."}
                </span>
              </span>
            </label>
          )}

          {error && <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">{error}</p>}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-800 text-xs text-slate-400 hover:text-white cursor-pointer">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-60 cursor-pointer">
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
