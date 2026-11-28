/** CSV de decisões no formato de referencias/modelo-decisoes.csv. Puro: serve ao servidor e à tela. */
import { DECISAO_COLUMNS, type DecisionRow } from "@/types/mobility";

/** Como no modelo, os textos livres vão sempre entre aspas; o resto, só quando precisa. */
const SEMPRE_ENTRE_ASPAS = new Set<string>(["texto_sugerido", "justificativa", "texto_final"]);

function celula(coluna: (typeof DECISAO_COLUMNS)[number], linha: DecisionRow): string {
  const bruto = linha[coluna];
  if (bruto === null || bruto === "") return "";
  const texto =
    coluna === "confianca_triagem" ? Number(bruto).toFixed(2) : String(bruto).replace(/\s*[\r\n]+\s*/g, " ");
  return SEMPRE_ENTRE_ASPAS.has(coluna) || /[",]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function decisoesCsv(linhas: DecisionRow[]): string {
  const corpo = linhas.map((linha) => DECISAO_COLUMNS.map((c) => celula(c, linha)).join(","));
  return [DECISAO_COLUMNS.join(","), ...corpo].join("\n") + "\n";
}
