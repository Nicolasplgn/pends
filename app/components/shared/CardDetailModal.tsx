"use client";

import { useEffect, useState } from "react";
import type { Module, Project } from "@prisma/client";
import { CardPlanning } from "./CardPlanning";
import { ClickupComment } from "./ClickupComment";
import { clickupLinkFrom } from "../../../lib/pends/clickup-text";
import { 
  AlertTriangle, Trash2, X, AlignLeft, MessageSquare, Send, Pencil
} from "lucide-react";
import type { CardDetails, KanbanColumn } from "../../types";
import { isCardOverdue } from "../../types";
import { 
  getCardDetails, updateCardDetails, addComment, deleteCard, getAssignees, updateCardAssignee, getEntregaDaFicha
} from "../../actions";

interface CardDetailModalProps {
  cardId: string | null;
  isOpen: boolean;
  onClose: () => void;
  modules: Module[];
  projects?: Project[];
  columns?: KanbanColumn[];
  onReload: () => void;
}

export function CardDetailModal({
  cardId,
  isOpen,
  onClose,
  modules,
  projects = [],
  columns = [],
  onReload,
}: CardDetailModalProps) {
  const [data, setData] = useState<CardDetails | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [priority, setPriority] = useState("Normal");
  const [dueDate, setDueDate] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [commentText, setCommentText] = useState("");
  const [assignee, setAssignee] = useState("");
  const [knownAssignees, setKnownAssignees] = useState<string[]>([]);
  // guardado com o id: ao trocar de ficha, a data da anterior não aparece
  const [entrega, setEntrega] = useState<{ cardId: string; quando: string | null } | null>(null);

  useEffect(() => {
    if (!isOpen || !cardId) return;
    let cancelled = false;

    getCardDetails(cardId).then((card) => {
      if (cancelled || !card) return;
      setData(card);
      setTitle(card.title);
      setDesc(card.description || "");
      setPriority(card.priority);
      setDueDate(card.dueDate ? new Date(card.dueDate).toISOString().split("T")[0] : "");
      setModuleId(card.moduleId || "");
      setAssignee(card.assignee || "");
      setLoadedFor(cardId);
    });

    getEntregaDaFicha(cardId).then((quando) => { if (!cancelled) setEntrega({ cardId, quando }); }).catch(() => {});
    getAssignees().then((list) => { if (!cancelled) setKnownAssignees(list); }).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen, cardId]);

  async function saveAssignee(value: string) {
    if (!cardId) return;
    const clean = value.trim();
    setAssignee(clean);
    await updateCardAssignee(cardId, clean || null);
    onReload();
  }

  const loading = !cardId || loadedFor !== cardId;

  async function handleSave(overrides?: {
    title?: string;
    desc?: string;
    priority?: string;
    dueDate?: string;
    moduleId?: string;
  }) {
    if (!cardId) return;
    await updateCardDetails(
      cardId,
      overrides?.title ?? title,
      overrides?.desc ?? desc,
      overrides?.priority ?? priority,
      overrides?.dueDate ?? dueDate,
      overrides?.moduleId ?? moduleId
    );
    onReload();
  }

  const [titleStatus, setTitleStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");

  async function saveTitle() {
    const clean = title.trim();
    if (!clean) {
      // Título vazio não vale: volta o que estava
      setTitle(data?.title ?? "");
      return;
    }
    if (clean === data?.title) return;
    setTitleStatus("saving");
    setSaveError("");
    try {
      await handleSave({ title: clean });
      setData((d) => (d ? { ...d, title: clean } : d));
      setTitle(clean);
      setTitleStatus("saved");
      setTimeout(() => setTitleStatus("idle"), 2000);
    } catch (err) {
      // Antes o erro sumia em silêncio; agora aparece no campo
      console.error("Erro ao salvar o título:", err);
      // Versão antiga do site aberta: recarrega pra pegar a nova (o texto digitado se perde, mas evita salvar "no vazio")
      if (/Server Action|older or newer deployment/i.test(err instanceof Error ? err.message : String(err))) {
        setSaveError("O site foi atualizado. Recarregando a página…");
        setTitleStatus("error");
        setTimeout(() => window.location.reload(), 1500);
        return;
      }
      setTitleStatus("error");
      setSaveError(err instanceof Error ? err.message : "Não foi possível salvar.");
    }
  }

  async function handleAddComment() {
    if (!cardId || !commentText.trim()) return;
    await addComment(cardId, commentText);
    setCommentText("");
    const updated = await getCardDetails(cardId);
    setData(updated);
  }

  async function handleDelete() {
    if (!cardId) return;
    if (confirm("Deseja realmente apagar esta pendência?")) {
      await deleteCard(cardId);
      onClose();
      onReload();
    }
  }

  if (!isOpen) return null;

  const overdue = isCardOverdue(data?.dueDate, data?.completed);

  return (
    <div 
      className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-50 sm:p-4"
      onClick={onClose}
    >
      <div 
        className="bg-[#1c1c1f] border border-slate-800 w-full max-w-2xl rounded-t-3xl sm:rounded-xl shadow-xl flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden text-slate-200 pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-slate-800/80 flex items-center justify-between bg-[#161618]">
          <div className="flex items-center gap-2">
            <span className="text-xs bg-blue-950 text-blue-300 border border-blue-800 px-2.5 py-1 rounded">
              FICHA #{cardId?.substring(0, 6)}
            </span>
            <span className="text-xs text-slate-500 ">Etapa: {data?.column?.title}</span>
            {data?.completed ? (
              <span className="text-[11px] bg-emerald-950 text-emerald-400 border border-emerald-800 px-2 py-0.5 rounded">
                ✓ Concluída
              </span>
            ) : overdue ? (
              <span className="text-[11px] bg-red-950 text-red-400 border border-red-800 px-2 py-0.5 rounded flex items-center gap-1">
                <AlertTriangle size={11} /> Vencida
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleDelete} className="p-2 text-slate-500 hover:text-red-400 rounded cursor-pointer"><Trash2 size={16}/></button>
            <button type="button" onClick={onClose} className="p-2 text-slate-500 hover:text-white rounded cursor-pointer"><X size={18}/></button>
          </div>
        </div>

        {entrega?.cardId === cardId && entrega.quando && (
          <p className="px-6 pt-3 text-xs text-emerald-400">
            Enviado ao Sirlovani em {new Date(entrega.quando).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })}
          </p>
        )}

        {loading ? (
          <div className="p-12 text-center text-slate-500 ">Carregando detalhes...</div>
        ) : (
          <div className="p-6 overflow-y-auto space-y-5 flex-1">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center justify-between mb-1">
                <span className="flex items-center gap-1.5"><Pencil size={11} /> Título da pendência (toque para editar)</span>
                {titleStatus === "saving" && <span className="text-slate-500 normal-case">salvando…</span>}
                {titleStatus === "saved" && <span className="text-emerald-400 normal-case">salvo ✓</span>}
                {titleStatus === "error" && <span className="text-rose-400 normal-case">não salvou ✕</span>}
              </label>
              <textarea
                rows={1}
                ref={(el) => {
                  // Cresce conforme o texto (títulos longos aparecem inteiros)
                  if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
                }}
                className="w-full bg-[#121214] border border-slate-800 hover:border-slate-600 p-2.5 rounded-xl text-base font-semibold text-white outline-none focus:border-blue-500 resize-none overflow-hidden leading-snug"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value.replace(/\n/g, " "));
                  e.target.style.height = "auto";
                  e.target.style.height = `${e.target.scrollHeight}px`;
                }}
                onKeyDown={(e) => {
                  // Enter salva (sai do campo); o título é uma linha só
                  if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); }
                }}
                onBlur={() => { void saveTitle(); }}
              />
              {titleStatus === "error" && (
                <p className="mt-1 text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
                  Não salvou: {saveError} Toque fora do campo pra tentar de novo, ou me mande um print desta mensagem.
                </p>
              )}
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Com quem está</label>
              <div className="flex flex-wrap items-center gap-1.5">
                {["", ...knownAssignees.filter((n) => n !== assignee), ...(assignee ? [assignee] : [])]
                  .filter((v, i, arr) => arr.indexOf(v) === i)
                  .map((name) => (
                    <button
                      key={name || "__me"}
                      type="button"
                      onClick={() => void saveAssignee(name)}
                      className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
                        assignee === name ? "border-violet-500/60 bg-violet-500/15 text-violet-200 font-semibold" : "border-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {name || "Comigo"}
                    </button>
                  ))}
                <input
                  placeholder="+ outra pessoa"
                  className="w-32 bg-[#121214] border border-slate-800 px-2 py-1 rounded-lg text-xs text-white outline-none focus:border-violet-500"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const v = (e.target as HTMLInputElement).value.trim();
                      if (v) {
                        void saveAssignee(v);
                        (e.target as HTMLInputElement).value = "";
                      }
                    }
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Módulo</label>
                <select 
                  className="w-full bg-[#121214] border border-slate-800 p-2 rounded-xl text-xs text-white outline-none cursor-pointer"
                  value={moduleId}
                  onChange={(e) => { 
                    const val = e.target.value; 
                    setModuleId(val); 
                    void handleSave({ moduleId: val }); 
                  }}
                >
                  <option value="">Sem Módulo</option>
                  {modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Prioridade</label>
                <select 
                  className="w-full bg-[#121214] border border-slate-800 p-2 rounded-xl text-xs text-white outline-none cursor-pointer"
                  value={priority}
                  onChange={(e) => { 
                    const val = e.target.value; 
                    setPriority(val); 
                    void handleSave({ priority: val }); 
                  }}
                >
                  <option>Baixa</option>
                  <option>Normal</option>
                  <option>Alta</option>
                  <option>Urgente</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Prazo / Vencimento</label>
                <input 
                  type="date"
                  className={`w-full bg-[#121214] border p-2 rounded-xl text-xs outline-none ${
                    overdue ? "border-red-500 text-red-400 font-semibold" : "border-slate-800 text-white"
                  }`}
                  value={dueDate}
                  onChange={(e) => { 
                    const val = e.target.value; 
                    setDueDate(val); 
                    void handleSave({ dueDate: val }); 
                  }}
                />
              </div>
            </div>

            {data && !loading && (
              <CardPlanning
                key={data.id}
                card={data}
                projects={projects}
                columns={columns}
                onChanged={onReload}
              />
            )}

            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1.5">
                <AlignLeft size={14} className="text-blue-400"/> Descrição e Informações Adicionais
              </label>
              <textarea 
                rows={4}
                className="w-full bg-[#121214] border border-slate-800 p-3 rounded-xl text-xs leading-relaxed text-slate-200 outline-none focus:border-blue-500 resize-none"
                placeholder="Insira detalhes..."
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                onBlur={() => { void handleSave(); }}
              />
              {cardId && clickupLinkFrom(desc) && (
                <div className="mt-2">
                  <ClickupComment
                    key={cardId}
                    cardId={cardId}
                    descricao={desc}
                    onPublished={(nota) => {
                      // a nota já foi gravada no servidor: entra aqui também, senão o próximo salvar a apagaria
                      if (!nota) return;
                      const juntar = (d: string) => [d.replace(/\s+$/, ""), nota].filter(Boolean).join("\n");
                      setDesc(juntar);
                      setData((d) => (d ? { ...d, description: juntar(d.description ?? "") } : d));
                      onReload();
                    }}
                  />
                </div>
              )}
            </div>

            <div className="border-t border-slate-800/80 pt-4">
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-3">
                <MessageSquare size={14} className="text-emerald-400"/> Observações / Histórico
              </label>
              
              <div className="space-y-2 mb-3 max-h-40 overflow-y-auto">
                {(data?.comments ?? []).map((c) => (
                  <div key={c.id} className="p-2.5 bg-[#121214] border border-slate-800/80 rounded-xl text-xs">
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span className="font-semibold text-blue-400">{c.user}</span>
                      <span>{new Date(c.createdAt).toLocaleTimeString('pt-BR')}</span>
                    </div>
                    <p className="text-slate-300">{c.text}</p>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <input 
                  className="flex-1 bg-[#121214] border border-slate-800 p-2 rounded-xl text-xs text-white outline-none focus:border-blue-500"
                  placeholder="Escrever uma observação..."
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void handleAddComment(); }}
                />
                <button type="button" onClick={() => { void handleAddComment(); }} className="bg-blue-600 hover:bg-blue-500 text-white p-2 rounded-xl cursor-pointer">
                  <Send size={15}/>
                </button>
              </div>
            </div>

          </div>
        )}
      </div>
    </div>
  );
}