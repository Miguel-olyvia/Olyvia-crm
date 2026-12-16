// BMG-Services (F2f, 16/12): as peças comuns dos sistemas da manutenção (ficha da lead e editor da Direção): o 3.º estado
// «a verificar na visita», os tipos de equipamento e de espaço da base (iguais aos de bmg_quest_equip_tipos/_espaco_tipos, para
// quando o catálogo não se pode ler), os campos das regras de sugestão e o texto de uma regra em português.
import type { PerguntaQuest } from "@/hooks/bmg/tiposQuest";
import type { CampoRegra, CondicaoSugerir, OpcaoValor, RegraSugerir } from "@/hooks/bmg/tiposSistemas";

/** O valor gravado para «a verificar na visita» (só na pergunta da variável sistemas.existe). */
export const VERIFICAR = "verificar";
export const VARIAVEL_EXISTE = "sistemas.existe";

export const EQUIPAMENTOS: OpcaoValor[] = [
  { valor: "elevador", rotulo: "Elevador" }, { valor: "bomba_agua", rotulo: "Bomba de água" }, { valor: "portao_garagem", rotulo: "Portão de garagem" },
  { valor: "quadro_eletrico", rotulo: "Quadro elétrico" }, { valor: "avac", rotulo: "AVAC" }, { valor: "extintores", rotulo: "Extintores / incêndio" },
  { valor: "grupo_gerador", rotulo: "Grupo gerador" }, { valor: "videoporteiro", rotulo: "Videoporteiro / acessos" }, { valor: "outro", rotulo: "Outro" },
];
export const ESPACOS: OpcaoValor[] = [
  { valor: "cave", rotulo: "Cave" }, { valor: "rc", rotulo: "R/C" }, { valor: "piso", rotulo: "Piso" }, { valor: "cobertura", rotulo: "Cobertura" },
  { valor: "maquinas", rotulo: "Casa das máquinas" }, { valor: "elevador", rotulo: "Elevador" }, { valor: "outro", rotulo: "Outro" },
];
export const CAMPOS_REGRA: CampoRegra[] = [
  { campo: "pisos", rotulo: "Pisos", tipo: "numero" }, { campo: "caves", rotulo: "Caves", tipo: "numero" },
  { campo: "fracoes_por_piso", rotulo: "Frações por piso", tipo: "numero" },
  { campo: "modelo", rotulo: "Modelo", tipo: "texto", valores: ["corporate", "residencial"] }, { campo: "nicho", rotulo: "Nicho", tipo: "texto" },
  { campo: "nivel", rotulo: "Nível", tipo: "texto", valores: ["Standard", "Premium", "Luxury"] },
  { campo: "estilo", rotulo: "Estilo", tipo: "texto", valores: ["azulejo", "pombalino", "moderno", "vidro"] }, { campo: "zona", rotulo: "Zona", tipo: "texto" },
];
export const SERVICOS_REGRA: OpcaoValor[] = [
  { valor: "S1", rotulo: "S1 Facility Management" }, { valor: "S2", rotulo: "S2 Manutenção" }, { valor: "S3", rotulo: "S3 Limpeza" }, { valor: "S4", rotulo: "S4 Concierge" },
];

/** Operadores das regras por tipo de campo. */
export const OPS_NUMERO = ["maior", "menor", "igual", "diferente", "preenchida", "vazia"] as const;
export const OPS_TEXTO = ["igual", "diferente", "em", "contem", "preenchida", "vazia"] as const;
export const ROTULO_OP_REGRA: Record<string, string> = {
  igual: "é", diferente: "não é", maior: "maior que", menor: "menor que", em: "é um de", contem: "contém", preenchida: "preenchido", vazia: "por preencher",
};
export const SEM_VALOR = (op: string | undefined) => op === "preenchida" || op === "vazia";

export const rotuloDe = (lista: readonly OpcaoValor[], v: string | null | undefined) => lista.find((x) => x.valor === v)?.rotulo ?? v ?? "";

/** A secção dos sistemas: de linhas fixas, com a pergunta «Existe» (sistemas.existe) ou marcada pelo servidor (aceita_outros). */
export function ehSeccaoSistemas(s: { modo: string; perguntas: readonly Pick<PerguntaQuest, "variavel">[]; aceita_outros?: boolean }): boolean {
  return s.modo === "linhas" && (!!s.aceita_outros || s.perguntas.some((p) => p.variavel === VARIAVEL_EXISTE));
}

/** A pergunta «Existe» da secção (a da variável; senão a 1.ª sim/não). */
export function perguntaExiste<P extends Pick<PerguntaQuest, "variavel" | "tipo">>(perguntas: readonly P[]): P | undefined {
  return perguntas.find((p) => p.variavel === VARIAVEL_EXISTE) ?? perguntas.find((p) => p.tipo === "sim_nao");
}

const fValor = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "—" : String(v));

/** Uma condição em português («Pisos maior que 4», «Serviço S4 pedido»). */
export function textoCondicaoRegra(c: CondicaoSugerir, campos: readonly CampoRegra[] = CAMPOS_REGRA): string {
  if ("servico" in c && c.servico) return `Serviço ${c.servico} pedido`;
  const op = ("op" in c ? c.op : undefined) ?? "igual";
  const nome = "campo" in c && c.campo
    ? campos.find((x) => x.campo === c.campo)?.rotulo ?? c.campo
    : ("variavel" in c && c.variavel) || ("pergunta" in c && c.pergunta) || "resposta";
  const valor = "valor" in c ? c.valor : undefined;
  return SEM_VALOR(op) ? `${nome} ${ROTULO_OP_REGRA[op]}` : `${nome} ${ROTULO_OP_REGRA[op] ?? op} ${fValor(valor)}`;
}

/** A regra em português: «Nunca», «Sempre» ou as condições ligadas por «ou»/«e». `undefined` = sem regra própria (fábrica). */
export function textoRegra(regra: RegraSugerir | null | undefined, campos: readonly CampoRegra[] = CAMPOS_REGRA): string {
  if (regra === null) return "Nunca sugerido";
  if (!regra) return "Regra de fábrica";
  if (!regra.condicoes?.length) return "Sempre sugerido";
  return regra.condicoes.map((c) => textoCondicaoRegra(c, campos)).join(regra.modo === "todas" ? " e " : " ou ");
}
