"use client";

// Lista: as tarefas agrupadas por etapa, uma linha cada.

import { Archive, CheckCircle2, Circle, FolderOpen, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { Menu } from "./Menu";
import type { KanbanColumn, KanbanCardData } from "../../types";
import { isCardOverdue } from "../../types";
import { useClickupLink } from "./clickupLinks";

interface KanbanTableViewProps {
  columns: KanbanColumn[];
  filteredCards: KanbanCardData[];
  onCardClick: (cardId: string) => void;
  onToggleComplete: (cardId: string) => void;
  onAddCard: (columnId: string) => void;
  onEditColumn: (col: KanbanColumn) => void;
  onArchiveDone: () => void;
  onOpenArchive: () => void;
}

export function KanbanTableView({ columns, filteredCards, onCardClick, onToggleComplete, onAddCard, onEditColumn, onArchiveDone, onOpenArchive }: KanbanTableViewProps) {
  const visible = new Set(filteredCards.map((c) => c.id));
  const groups = columns
    .map((col) => ({ col, cards: col.cards.filter((c) => visible.has(c.id)) }))
    .filter((g) => g.cards.length > 0);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-5 space-y-7">
        {groups.map(({ col, cards }) => (
          <section key={col.id}>
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800">
              <h2 className="text-sm font-medium text-slate-200">
                {col.title} <span className="text-slate-600">{cards.length}</span>
              </h2>
              <Menu
                title={`Ações de ${col.title}`}
                trigger={
                  <span className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-800 text-xs text-slate-400 hover:text-white hover:bg-slate-800">
                    <MoreHorizontal size={14} /> Ações
                  </span>
                }
                items={[
                  { label: "Nova pendência aqui", icon: <Plus size={13} />, onSelect: () => onAddCard(col.id) },
                  { label: "Renomear / tipo", icon: <Pencil size={13} />, onSelect: () => onEditColumn(col) },
                  ...(col.isDone
                    ? [
                        { label: "Arquivar concluídos", icon: <Archive size={13} />, separator: true, onSelect: onArchiveDone },
                        { label: "Ver arquivo", icon: <FolderOpen size={13} />, onSelect: onOpenArchive },
                      ]
                    : []),
                ]}
              />
            </div>
            <ul className="divide-y divide-slate-800/60">
              {cards.map((card) => {
                const late = isCardOverdue(card.dueDate, card.completed);
                return (
                  <li key={card.id} className="flex items-center gap-3 py-2.5 flex-wrap sm:flex-nowrap">
                    <button type="button" onClick={() => onToggleComplete(card.id)} className="shrink-0 text-slate-600 hover:text-emerald-400 cursor-pointer" title={card.completed ? "Reabrir" : "Concluir"} aria-label={card.completed ? "Reabrir" : "Concluir"}>
                      {card.completed ? <CheckCircle2 size={17} className="text-emerald-400" /> : <Circle size={17} />}
                    </button>
                    <button type="button" onClick={() => onCardClick(card.id)} className="flex-1 min-w-0 text-left cursor-pointer">
                      <span className={`block text-sm truncate ${card.completed ? "text-slate-500 line-through" : "text-slate-100"}`}>{card.title}</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-500">
                        {card.module && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: card.module.color }} />}
                        <span className="truncate">{card.module?.title ?? "Sem módulo"}</span>
                        {(card.priority === "Urgente" || card.priority === "Alta") && <span className="text-amber-400">{card.priority}</span>}
                      </span>
                    </button>
                    <ClickupEtapa cardId={card.id} completed={card.completed} />
                    {card.dueDate && (
                      <span className={`shrink-0 text-xs ${late ? "text-rose-400" : "text-slate-500"}`}>
                        {new Date(card.dueDate).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="py-12 text-center text-sm text-slate-500">Nenhuma tarefa com esses filtros.</p>}
      </div>
    </div>
  );
}

/** Etapa em que a tarefa está no ClickUp; âmbar quando não bate com o Pends. */
function ClickupEtapa({ cardId, completed }: { cardId: string; completed: boolean }) {
  const clickup = useClickupLink(cardId);
  // ocupa a coluna mesmo sem ClickUp, para as datas ficarem alinhadas
  if (!clickup) return <span className="hidden sm:block w-44 shrink-0" />;
  const off = !clickup.waiting && clickup.done !== completed;
  return (
    <a
      href={clickup.url}
      target="_blank"
      rel="noreferrer"
      title={off ? "No ClickUp está diferente do Pends: confira" : `ClickUp · ${clickup.list}`}
      className="order-last sm:order-none w-full sm:w-44 shrink-0 pl-7 sm:pl-0 text-xs truncate hover:underline"
    >
      <span className="text-slate-600">ClickUp </span>
      <span className={off ? "text-amber-300" : "text-slate-300"}>{clickup.status}</span>
    </a>
  );
}
