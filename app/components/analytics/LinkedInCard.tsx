"use client";

// Card "LinkedIn" da seção do conector Eu: perfil, linha do tempo das experiências,
// formação, certificações, idiomas e competências.

import { useMemo, useState } from "react";
import {
  AlertTriangle, Award, Briefcase, ChevronDown, ChevronUp, ExternalLink, GraduationCap, Languages, Linkedin, MapPin, Search, X,
} from "lucide-react";
import type { EuLinkedin, EuLinkedinExperiencia } from "../../types";

const MESES_EN: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};
const MESES_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIA = 86_400_000;

/** "May 2025" → { ano: 2025, mes: 4 }; "2019" → { ano: 2019, mes: null }. */
function lerData(s: string | null | undefined): { ano: number; mes: number | null } | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  const m = t.match(/^([a-z]+)\.?\s+(\d{4})$/);
  if (m && MESES_EN[m[1]] !== undefined) return { ano: Number(m[2]), mes: MESES_EN[m[1]] };
  const a = t.match(/^(\d{4})$/);
  if (a) return { ano: Number(a[1]), mes: null };
  return null;
}

const fmt = (s: string | null | undefined) => {
  if (!s) return "—";
  if (s.trim().toLowerCase() === "atual") return "atual";
  const d = lerData(s);
  if (!d) return s;
  return d.mes === null ? String(d.ano) : `${MESES_PT[d.mes]}/${d.ano}`;
};

const ehAtual = (fim: string | null | undefined) => !!fim && fim.trim().toLowerCase() === "atual";

/** Duração em meses (inclusiva), contando o mês de início e o de fim, como o LinkedIn. */
function duracao(inicio: string | null, fim: string | null, agora: number) {
  const a = lerData(inicio);
  if (!a) return null;
  let b: { ano: number; mes: number | null } | null;
  if (ehAtual(fim)) {
    const d = new Date(agora);
    b = { ano: d.getFullYear(), mes: d.getMonth() };
  } else b = lerData(fim);
  if (!b) return null;
  const meses = (b.ano - a.ano) * 12 + ((b.mes ?? 11) - (a.mes ?? 0)) + 1;
  if (meses <= 0) return null;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  const pa = anos ? `${anos} ${anos === 1 ? "ano" : "anos"}` : "";
  const pm = resto ? `${resto} ${resto === 1 ? "mês" : "meses"}` : "";
  return [pa, pm].filter(Boolean).join(" e ");
}

const periodo = (i: string | null, f: string | null) => `${fmt(i)} – ${fmt(f)}`;

function Recolhivel({ texto, linhas = 3, rotulo = "ver mais" }: { texto: string; linhas?: number; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = texto.length > 220 || texto.split("\n").length > linhas;
  return (
    <div>
      <p className={`text-xs text-slate-300 whitespace-pre-line ${!aberto && longo ? (linhas === 2 ? "line-clamp-2" : "line-clamp-3") : ""}`}>{texto}</p>
      {longo && (
        <button type="button" onClick={() => setAberto((v) => !v)} className="mt-1 inline-flex items-center gap-0.5 text-[11px] text-blue-300 hover:underline cursor-pointer">
          {aberto ? <>ver menos <ChevronUp size={12} /></> : <>{rotulo} <ChevronDown size={12} /></>}
        </button>
      )}
    </div>
  );
}

function Experiencia({ e, agora, ultima }: { e: EuLinkedinExperiencia; agora: number; ultima: boolean }) {
  const atual = ehAtual(e.fim);
  const dur = duracao(e.inicio, e.fim, agora);
  return (
    <li className="relative pl-6 pb-4">
      {!ultima && <span className="absolute left-[7px] top-4 bottom-0 w-px bg-slate-800" aria-hidden />}
      <span className={`absolute left-0 top-1 w-3.5 h-3.5 rounded-full border-2 ${atual ? "bg-emerald-500/30 border-emerald-400" : "bg-[#0b101f] border-slate-600"}`} aria-hidden />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="text-sm font-semibold text-white">{e.cargo}</p>
        {atual && <span className="text-[10px] font-mono px-1.5 py-px rounded bg-emerald-500/15 text-emerald-300">atual</span>}
      </div>
      <p className="text-xs text-slate-300">{e.empresa}</p>
      <p className="text-[11px] font-mono text-slate-500">
        {periodo(e.inicio, e.fim)}{dur ? ` · ${dur}` : ""}{e.local ? ` · ${e.local}` : ""}
      </p>
      {e.descricao && (
        <div className="mt-1">
          <Recolhivel texto={e.descricao} linhas={2} rotulo="ver descrição" />
        </div>
      )}
    </li>
  );
}

const MOSTRA_COMPETENCIAS = 15;

export function LinkedInCard({ li, agora }: { li: EuLinkedin | null; agora: number }) {
  const [busca, setBusca] = useState("");
  const [todas, setTodas] = useState(false);
  const [todasExp, setTodasExp] = useState(false);

  const competencias = useMemo(() => {
    if (!li) return [];
    const q = busca.trim().toLowerCase();
    return q ? li.competencias.filter((c) => c.toLowerCase().includes(q)) : li.competencias;
  }, [li, busca]);

  if (!li) {
    return (
      <div className="bg-[#0b101f] border border-slate-800/90 rounded-3xl p-4 sm:p-5 flex items-start gap-3">
        <Linkedin size={18} className="text-sky-400 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold text-white">LinkedIn não importado</p>
          <p className="text-xs text-slate-400 mt-0.5">Peça ao Claude: <span className="text-slate-200">&ldquo;importa meu LinkedIn&rdquo;</span>.</p>
        </div>
      </div>
    );
  }

  const atual = li.experiencias.find((e) => ehAtual(e.fim)) ?? null;
  const importado = li.importado_em ? new Date(li.importado_em) : null;
  const diasImport = importado && !Number.isNaN(importado.getTime()) ? Math.floor((agora - importado.getTime()) / DIA) : null;
  const velho = diasImport !== null && diasImport > 180;
  const exps = todasExp ? li.experiencias : li.experiencias.slice(0, 6);
  const visiveis = todas || busca.trim() ? competencias : competencias.slice(0, MOSTRA_COMPETENCIAS);

  return (
    <div className="bg-[#0b101f] border border-slate-800/90 rounded-3xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h4 className="text-xs font-bold text-white uppercase tracking-wide font-mono flex items-center gap-2">
          <Linkedin size={14} className="text-sky-400" /> LinkedIn
        </h4>
        {importado && (
          <span className={`text-[11px] font-mono ${velho ? "text-amber-300" : "text-slate-500"}`} title={li.importado_em}>
            importado em {importado.toLocaleDateString("pt-BR")}
          </span>
        )}
      </div>

      {velho && (
        <p className="mb-3 flex items-start gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
          <AlertTriangle size={13} className="shrink-0 mt-px" />
          Importado há {diasImport} dias. Exporte de novo do LinkedIn e peça ao Claude para reimportar.
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* PERFIL + FORMAÇÃO + CERTIFICAÇÕES + IDIOMAS */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div>
            <p className="text-base font-black text-white leading-tight">{li.nome}</p>
            {li.titulo && <p className="text-xs text-slate-300 mt-0.5">{li.titulo}</p>}
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
              {li.local && <span className="inline-flex items-center gap-1"><MapPin size={11} /> {li.local}</span>}
              {li.setor && <span>{li.setor}</span>}
            </p>
            {atual && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2 py-1">
                <Briefcase size={12} /> {atual.cargo} · {atual.empresa}
              </p>
            )}
          </div>

          {li.resumo && (
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-500 mb-1">Resumo</p>
              <Recolhivel texto={li.resumo} />
            </div>
          )}

          {li.formacao.length > 0 && (
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-500 mb-1 flex items-center gap-1"><GraduationCap size={12} /> Formação</p>
              <ul className="space-y-1.5">
                {li.formacao.map((f, i) => (
                  <li key={i} className="text-xs">
                    <p className="text-slate-200 font-semibold">{f.escola}</p>
                    <p className="text-slate-400">{[f.curso, f.inicio || f.fim ? periodo(f.inicio, f.fim) : null].filter(Boolean).join(" · ")}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {li.certificacoes.length > 0 && (
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-500 mb-1 flex items-center gap-1"><Award size={12} /> Certificações</p>
              <ul className="space-y-1">
                {li.certificacoes.map((c, i) => (
                  <li key={i} className="text-xs flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      {c.url ? (
                        <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-blue-300 hover:underline inline-flex items-center gap-1">
                          {c.nome} <ExternalLink size={10} className="shrink-0" />
                        </a>
                      ) : (
                        <span className="text-slate-200">{c.nome}</span>
                      )}
                      {c.emissor && <span className="text-slate-500"> · {c.emissor}</span>}
                    </span>
                    {c.inicio && <span className="text-[10px] font-mono text-slate-500 shrink-0">{fmt(c.inicio)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {li.idiomas.length > 0 && (
            <div>
              <p className="text-[10px] font-mono uppercase text-slate-500 mb-1 flex items-center gap-1"><Languages size={12} /> Idiomas</p>
              <p className="text-xs text-slate-300">{li.idiomas.map((l) => (l.nivel ? `${l.nome} (${l.nivel})` : l.nome)).join(" · ")}</p>
            </div>
          )}
        </div>

        {/* LINHA DO TEMPO */}
        <div className="lg:col-span-3 min-w-0">
          <p className="text-[10px] font-mono uppercase text-slate-500 mb-2 flex items-center gap-1">
            <Briefcase size={12} /> Experiências <span className="text-slate-600">· {li.experiencias_total}</span>
          </p>
          {li.experiencias.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma experiência no perfil importado.</p>
          ) : (
            <>
              <ol>
                {exps.map((e, i) => (
                  <Experiencia key={`${e.empresa}-${e.inicio}-${i}`} e={e} agora={agora} ultima={i === exps.length - 1} />
                ))}
              </ol>
              {li.experiencias.length > 6 && (
                <button type="button" onClick={() => setTodasExp((v) => !v)} className="text-[11px] text-blue-300 hover:underline cursor-pointer">
                  {todasExp ? "mostrar menos" : `mostrar todas (${li.experiencias.length})`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* COMPETÊNCIAS */}
      {li.competencias.length > 0 && (
        <div className="mt-4 pt-4 border-t border-slate-800/70">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <p className="text-[10px] font-mono uppercase text-slate-500">Competências · {li.competencias.length}</p>
            <div className="relative sm:w-56">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar competência"
                className="w-full bg-[#050811] border border-slate-800 pl-7 pr-7 py-1.5 rounded-lg text-xs text-white placeholder:text-slate-500 outline-none focus:border-sky-500"
              />
              {busca && (
                <button type="button" onClick={() => setBusca("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white cursor-pointer" aria-label="Limpar busca">
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
          {visiveis.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma competência com &ldquo;{busca}&rdquo;.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {visiveis.map((c) => (
                <span key={c} className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/25 text-sky-200">{c}</span>
              ))}
            </div>
          )}
          {!busca.trim() && li.competencias.length > MOSTRA_COMPETENCIAS && (
            <button type="button" onClick={() => setTodas((v) => !v)} className="mt-2 text-[11px] text-blue-300 hover:underline cursor-pointer">
              {todas ? "mostrar menos" : `mostrar todas (${li.competencias.length})`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
