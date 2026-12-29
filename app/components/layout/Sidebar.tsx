"use client";

import type { Module } from "@prisma/client";
import { 
  Activity, Layout, Wallet, Sun, 
  Plus, Pencil, Trash2, LogOut, X, Search, KeyRound } from "lucide-react";

interface SidebarProps {
  activeTab: "today" | "dashboard" | "kanban" | "finances" | "cofre";
  setActiveTab: (tab: "today" | "dashboard" | "kanban" | "finances" | "cofre") => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  modules: Module[];
  activeModuleFilter: string;
  onOpenModuleModal: (mod?: Module) => void;
  onDeleteModule: (id: string) => void;
  onLogout: () => void;
  onOpenPalette?: () => void;
  onOpenModule: (mod: Module) => void;
}

export function Sidebar({
  activeTab,
  setActiveTab,
  mobileMenuOpen,
  setMobileMenuOpen,
  modules,
  activeModuleFilter,
  onOpenModuleModal,
  onDeleteModule,
  onLogout,
  onOpenPalette,
  onOpenModule,
}: SidebarProps) {
  return (
    <>
      {/* BACKDROP MOBILE */}
      {mobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/70 z-40 md:hidden "
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* ASIDE CONTAINER */}
      <aside className={`fixed inset-y-0 left-0 z-50 md:static w-64 bg-[#161618] border-r border-slate-800/80 flex flex-col shrink-0 transition-transform duration-300 ${
        mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
      }`}>
        {/* LOGO HEADER */}
        <div className="h-16 flex items-center justify-between px-6 border-b border-slate-800/70">
          <span className="font-semibold text-base text-white">Pends</span>
          <button 
            type="button" 
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden text-slate-400 hover:text-white p-1 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* NAVEGAÇÃO */}
        <nav className="px-3 py-3 space-y-0.5 border-b border-slate-800">
          {([
            ["today", "Hoje", Sun],
            ["dashboard", "Painel", Activity],
            ["kanban", "Tarefas", Layout],
            ["finances", "Finanças", Wallet],
            ["cofre", "Cofre", KeyRound],
          ] as const).map(([tab, label, Icon]) => (
            <button
              key={tab}
              type="button"
              aria-current={activeTab === tab ? "page" : undefined}
              onClick={() => { setActiveTab(tab); setMobileMenuOpen(false); }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm cursor-pointer ${
                activeTab === tab ? "bg-slate-800 text-white font-medium" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
              }`}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>

        {/* MÓDULOS DE VIDA */}
        <div className="px-4 py-3 flex-1 overflow-y-auto mt-1">
          <div className="flex items-center justify-between mb-3 text-xs text-slate-500">
            <span>Módulos</span>
            <button 
              type="button" 
              onClick={() => onOpenModuleModal()} 
              className="p-1 hover:bg-blue-600/20 rounded text-blue-400 transition-colors cursor-pointer"
              title="Criar novo módulo"
            >
              <Plus size={15}/>
            </button>
          </div>
          <div className="space-y-1.5">
            {modules.map((m) => (
              <div 
                key={m.id} 
                onClick={() => { onOpenModule(m); setMobileMenuOpen(false); }}
                className={`group flex items-center justify-between px-3 py-1.5 rounded-lg text-sm cursor-pointer ${
                  activeTab === "kanban" && activeModuleFilter === m.id ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="truncate">{m.title}</span>
                </div>
                <div className="flex items-center gap-1 md:opacity-40 group-hover:opacity-100 focus-within:opacity-100" onClick={e => e.stopPropagation()}>
                  <button 
                    type="button" 
                    onClick={() => onOpenModuleModal(m)} 
                    className="p-1 text-slate-400 hover:text-blue-400 rounded cursor-pointer"
                    title="Editar módulo"
                  >
                    <Pencil size={12}/>
                  </button>
                  <button 
                    type="button" 
                    onClick={() => onDeleteModule(m.id)} 
                    className="p-1 text-slate-400 hover:text-red-400 rounded cursor-pointer"
                    title="Excluir módulo"
                  >
                    <Trash2 size={12}/>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {onOpenPalette && (
          <div className="px-4 pb-3">
            <button
              type="button"
              onClick={() => { setMobileMenuOpen(false); onOpenPalette(); }}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-800 bg-[#121214] text-xs text-slate-400 hover:text-white hover:border-slate-600 cursor-pointer"
            >
              <span className="flex items-center gap-2"><Search size={13} /> Buscar / ações</span>
              <kbd className="text-[11px] font-mono border border-slate-700 rounded px-1.5">Ctrl K</kbd>
            </button>
          </div>
        )}

        <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between">
          <span className="text-sm text-slate-400">Nicolas</span>
          <button type="button" onClick={onLogout} className="text-slate-500 hover:text-red-400 cursor-pointer p-1" title="Sair">
            <LogOut size={16} />
          </button>
        </div>
      </aside>
    </>
  );
}