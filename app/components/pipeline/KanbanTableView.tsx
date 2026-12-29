"use client";

// Lista: as tarefas agrupadas por etapa, uma linha cada.

import { CheckCircle2, Circle } from "lucide-react";
import type { KanbanColumn, KanbanCardData } from "../../types";
import { isCardOverdue } from "../../types";

interface KanbanTableViewProps {
  columns: KanbanColumn[];
  filteredCards: KanbanCardData[];
  onCardClick: (cardId: string) => void;
  onToggleComplete: (cardId: string) => void;
}

export function KanbanTableView({ columns, filteredCards, onCardClick, onToggleComplete }: KanbanTableViewProps) {
  const visible = new Set(filteredCards.map((c) => c.id));
  const groups = columns
    .map((col) => ({ col, cards: col.cards.filter((c) => visible.has(c.id)) }))
    .filter((g) => g.cards.length > 0);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-5 space-y-7">
        {groups.map(({ col, cards }) => (
          <section key={col.id}>
            <h2 className="pb-2 border-b border-slate-800 text-sm font-medium text-slate-200">
              {col.title} <span className="text-slate-600">{cards.length}</span>
            </h2>
            <ul className="divide-y divide-slate-800/60">
              {cards.map((card) => {
                const late = isCardOverdue(card.dueDate, card.completed);
                return (
                  <li key={card.id} className="flex items-center gap-3 py-2.5">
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
