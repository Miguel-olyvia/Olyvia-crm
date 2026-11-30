/**
 * A resposta de `rpc_patrimonio_campos_ler` como `CamposTipoLidos` (P3b), e dois ajudantes das definições. Só leitura e texto: a lógica dos valores vive em `camposTipo.ts`.
 * Uma linha ilegível fica de fora (nunca se inventa um valor); a base antiga, sem a RPC, é tratada pelo hook.
 */
import { FORMATOS_CAMPO, TIPOS_DADO, type CamposTipoLidos, type DefCampo, type FormatoCampo, type OpcaoCampo, type Subtipo, type TipoDado } from "./camposTipo";
import type { GrupoAtivo } from "./tipos";

type Linha = Record<string, unknown>;
const linhas = (v: unknown): Linha[] => (Array.isArray(v) ? v.filter((x): x is Linha => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const txt = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};
const grupoDe = (v: unknown): GrupoAtivo | null => (v === "servico" || v === "estrutura" || v === "pessoa" ? v : null);

function opcoesDaResposta(v: unknown): OpcaoCampo[] | null {
  if (!Array.isArray(v)) return null;
  return linhas(v).flatMap((o) => {
    const chave = txt(o.chave);
    const rotuloPt = txt(o.rotulo_pt);
    return chave && rotuloPt ? [{ chave, rotuloPt, rotuloEn: txt(o.rotulo_en), ativa: o.ativa !== false }] : [];
  });
}

/** As definições, os subtipos, as chaves fixas e as contagens de `rpc_patrimonio_campos_ler`. */
export function camposTipoLidosDaResposta(dados: unknown): CamposTipoLidos {
  const raiz: Linha = dados && typeof dados === "object" && !Array.isArray(dados) ? (dados as Linha) : {};
  const uso = new Map<string, { n: number; opcoes: Record<string, number> }>();
  for (const u of linhas(raiz.uso)) {
    const id = txt(u.def_id);
    if (!id) continue;
    const opcoes: Record<string, number> = {};
    if (u.opcoes && typeof u.opcoes === "object" && !Array.isArray(u.opcoes)) {
      for (const [k, v] of Object.entries(u.opcoes as Linha)) opcoes[k] = num(v) ?? 0;
    }
    uso.set(id, { n: num(u.n) ?? 0, opcoes });
  }
  const subtipos = linhas(raiz.subtipos).flatMap((s): Subtipo[] => {
    const id = txt(s.id);
    const grupo = grupoDe(s.grupo);
    const chave = txt(s.chave);
    const rotuloPt = txt(s.rotulo_pt);
    return id && grupo && chave && rotuloPt
      ? [{ id, grupo, tipo: txt(s.tipo), chave, rotuloPt, rotuloEn: txt(s.rotulo_en), ordem: num(s.ordem) ?? 100, ativo: s.ativo !== false }]
      : [];
  });
  const defs = linhas(raiz.defs).flatMap((d): DefCampo[] => {
    const id = txt(d.id);
    const grupo = grupoDe(d.grupo);
    const chave = txt(d.chave);
    const rotuloPt = txt(d.rotulo_pt);
    const tipoDado = (TIPOS_DADO as readonly unknown[]).includes(d.tipo_dado) ? (d.tipo_dado as TipoDado) : null;
    if (!id || !grupo || !chave || !rotuloPt || !tipoDado) return [];
    const formato = (FORMATOS_CAMPO as readonly unknown[]).includes(d.formato) ? (d.formato as FormatoCampo) : null;
    const u = uso.get(id);
    return [{
      id, grupo, tipo: txt(d.tipo), subtipoId: txt(d.subtipo_id), chave, rotuloPt, rotuloEn: txt(d.rotulo_en), ajudaPt: txt(d.ajuda_pt), ajudaEn: txt(d.ajuda_en), tipoDado,
      opcoes: opcoesDaResposta(d.opcoes), textoMax: num(d.texto_max), minimo: num(d.minimo), maximo: num(d.maximo), casas: num(d.casas), formato, unidade: txt(d.unidade),
      obrigatorio: d.obrigatorio === true, ordem: num(d.ordem) ?? 100, ativo: d.ativo !== false, nAtivos: u ? u.n : null, nPorOpcao: u ? u.opcoes : {},
    }];
  });
  const fixos: Record<string, string[]> = {};
  if (raiz.fixos && typeof raiz.fixos === "object" && !Array.isArray(raiz.fixos)) {
    for (const [k, v] of Object.entries(raiz.fixos as Linha)) if (Array.isArray(v)) fixos[k] = v.filter((x): x is string => typeof x === "string");
  }
  return { subtipos, defs, fixos, podeConfigurar: raiz.pode_configurar === true };
}

/** O âmbito de uma definição, como chave dos fixos e da lista da esquerda: `grupo/tipo` (serviço: `servico/-`). */
export const chaveDoTipo = (grupo: GrupoAtivo, tipo: string | null): string => `${grupo}/${tipo ?? "-"}`;

/** Gera o identificador (chave) de um campo a partir do nome: minúsculas, sem acentos, `_` entre palavras, começa por letra, até 40 caracteres. */
export function chaveDoRotulo(rotulo: string): string {
  const base = rotulo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const comLetra = /^[a-z]/.test(base) ? base : base === "" ? "" : `c_${base}`;
  return comLetra.slice(0, 40).replace(/_+$/g, "");
}
