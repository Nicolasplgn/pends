"use client";

import { createContext, useContext } from "react";

/** Tarefa do ClickUp ligada a uma pendência (pelo link na descrição ou pelo título). */
export interface ClickupLink {
  taskId: string;
  status: string;
  url: string;
  list: string;
  done: boolean;
  /** "3 git": feita, aguardando subir — combina com aberta e concluída */
  waiting: boolean;
}

/** cardId → tarefa do ClickUp. Vem da última foto (painel ClickUp × Pends). */
export const ClickupLinksContext = createContext<Map<string, ClickupLink>>(new Map());

export const useClickupLink = (cardId: string) => useContext(ClickupLinksContext).get(cardId);
