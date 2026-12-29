// Estilo único dos gráficos (Recharts).
export const CHART = {
  income: "#34d399",
  expense: "#f87171",
  main: "#a1a1aa",
  accent: "#60a5fa",
  warn: "#fbbf24",
  grid: "#27272b",
} as const;

export const axisProps = {
  tick: { fill: "#7c7c85", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

export const tooltipProps = {
  contentStyle: { background: "#1c1c1f", border: "1px solid #38383f", borderRadius: 8, fontSize: 12, padding: "8px 10px" },
  labelStyle: { color: "#a1a1aa", marginBottom: 2 },
  itemStyle: { color: "#f4f4f5", padding: 0 },
  cursor: { fill: "rgba(255,255,255,0.04)" },
} as const;

/** Eixo de dinheiro compacto: 950 · 1,2 mil */
export const shortMoney = (v: number) =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : String(Math.round(v));
