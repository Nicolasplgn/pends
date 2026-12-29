// Dados do conector pessoal "Eu" (GET https://eu-mcp.vercel.app/api/resumo).

export type EuPrioridade = "alta" | "media" | "baixa";
export type EuStatusProjeto = "ativo" | "recente" | "parado" | "antigo" | "desconhecido";

export interface EuAviso {
  prioridade: EuPrioridade;
  area: string;
  texto: string;
  sugestao?: string;
}

export interface EuDisco {
  letra: string;
  rotulo: string;
  livre_gb: number;
  total_gb: number;
  usado_pct: number;
}

/** GB livres por dia (últimos 30 dias). */
export interface EuHistoricoDisco {
  data: string;
  "C:"?: number;
  "D:"?: number;
}

export interface EuProjeto {
  nome: string;
  projeto_no_pends: string | null;
  status: EuStatusProjeto;
  stack: string[];
  ultima_atividade: string | null;
  ultimo_commit: { data: string; mensagem: string } | null;
  alteracoes_sem_commit: number;
  semana: { commits: number; sessoes_claude: number };
}

export interface EuResumo {
  atualizado_em: string | null;
  avisos: EuAviso[];
  discos: EuDisco[];
  historico_discos: EuHistoricoDisco[];
  projetos: EuProjeto[];
  semana: { periodo: string; por_dia: Record<string, string> };
  github: { login: string; repos: number; prs_abertos: { repo: string; numero: number; titulo: string; url: string }[] } | null;
  claude_code: { skills: number; agentes: number; conectores: string[] } | null;
  linkedin: EuLinkedin | null;
  sites: EuSites | null;
  entregas: EuEntrega[];
}

export interface EuSite {
  nome: string;
  url: string;
  no_ar: boolean;
  status?: number;
  ms: number;
  erro?: string;
  certificado_dias?: number;
}

export interface EuSites {
  verificado_em: string;
  sem_internet: boolean;
  sites: EuSite[];
}

/** Entrega ao Sirlovani (até 10, da mais nova para a mais antiga). */
export interface EuEntrega {
  id: string;
  quando: string;
  ficha: string | null;
  nota: string | null;
  arquivos: number;
  /** Arquivos que mudaram depois da entrega (pode ter sido de propósito). */
  a_conferir: string[];
}

export interface EuLinkedinExperiencia {
  empresa: string;
  cargo: string;
  descricao: string | null;
  local: string | null;
  /** em inglês, ex.: "May 2025" */
  inicio: string | null;
  /** "atual" no emprego atual */
  fim: string | null;
}

export interface EuLinkedin {
  nome: string;
  titulo: string;
  resumo: string | null;
  local: string | null;
  setor: string | null;
  importado_em: string;
  experiencias_total: number;
  experiencias: EuLinkedinExperiencia[];
  formacao: { escola: string; curso: string | null; inicio: string | null; fim: string | null }[];
  competencias: string[];
  certificacoes: { nome: string; emissor: string | null; inicio: string | null; fim: string | null; url: string | null }[];
  idiomas: { nome: string; nivel: string | null }[];
}

/** O que a seção do Analytics recebe: nunca lança erro, sempre um estado. */
export type EuResultado =
  | { estado: "ok"; dados: EuResumo; buscadoEm: string }
  | { estado: "dev"; motivo: string }
  | { estado: "oidc_desligado"; motivo: string }
  | { estado: "indisponivel"; motivo: string; ultimoSucesso: string | null };
