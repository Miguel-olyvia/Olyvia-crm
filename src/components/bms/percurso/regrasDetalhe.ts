// O detalhe de um serviço na proposta, para o cliente: os números em cima, os dias da semana e as linhas agrupadas (por piso na limpeza, por
// frequência na manutenção). Só lê o que a proposta já tem de público: nunca há custos nem margens.
import type { Servico } from "@/lib/bms/tipos";
import { usaDiasDaSemana } from "../contratos/regrasContratos";
import { lerDitos, minutosDePausa, textoFrequencia, textoRotina } from "./orcamento/contas";
import { metros } from "./regrasLevantamento";
import type { ItemProposta, LinhaProposta } from "./regrasPercurso";

export interface GrupoDetalhe { nome: string; medida: string; itens: ItemProposta[] }
export interface DetalheServico {
  factos: { rotulo: string; valor: string }[];
  /** Os dias em que há serviço, quando são os mesmos em todas as linhas. */ dias: number[] | null;
  /** A rotina igual em todas; não se repete linha a linha. */ comum: string | null;
  grupos: GrupoDetalhe[];
}

const conta = (n: number, um: string, varios: string) => ({ rotulo: n === 1 ? um : varios, valor: n.toLocaleString("pt-PT") });
const pausaDe = (i: ItemProposta) => { const { almoco, pausa } = lerDitos(i.detalhe); return minutosDePausa({ tipo: "posto", min: i.min, almoco, pausa }); };
const iguais = (l: readonly string[]): boolean => l.length > 0 && l.every((x) => x === l[0]);

export function detalheDoServico(l: Pick<LinhaProposta, "servico" | "itens">): DetalheServico {
  const itens = l.itens ?? [], s: Servico = l.servico, posto = s === "concierge";
  const rotinas = itens.map((i) => textoRotina(i, posto)), comum = iguais(rotinas) && rotinas[0] ? rotinas[0] : null;
  const comDias = itens.filter((i) => i.freq && usaDiasDaSemana(i.freq) && i.dias.length), marcas = comDias.map((i) => [...i.dias].sort((a, b) => a - b).join());
  const dias = comDias.length === itens.length && iguais(marcas) ? [...comDias[0]!.dias].sort((a, b) => a - b) : null;
  const m2 = (x: readonly ItemProposta[]) => x.reduce((t, i) => t + (i.m2 ?? 0), 0), qtd = (x: readonly ItemProposta[]) => x.reduce((t, i) => t + i.qtd, 0);

  const factos: DetalheServico["factos"] = [];
  if (s === "limpeza") {
    const areas = itens.filter((i) => i.m2 != null);
    if (areas.length) factos.push(conta(areas.length, "área", "áreas"));
    if (m2(areas)) factos.push({ rotulo: "no total", valor: metros(m2(areas)) });
  } else if (s === "manutencao") {
    // uma linha sem rotina é um custo (peças, consumíveis), e não um equipamento
    const n = qtd(itens.filter((i) => i.freq)); if (n) factos.push(conta(n, "equipamento", "equipamentos"));
  } else {
    const n = qtd(itens.filter((i) => i.freq)); if (n) factos.push(conta(n, "pessoa", "pessoas"));
    // só se todas as linhas tiverem dias e horas: um total a meio enganava
    const comRotina = itens.filter((i) => i.freq), certas = comRotina.length > 0 && comRotina.every((i) => (i.freq === "diaria" || i.freq === "semanal") && i.dias.length > 0 && i.min != null);
    if (certas) factos.push({ rotulo: "por semana", valor: `${(Math.round((comRotina.reduce((t, i) => t + i.dias.length * (i.min! - pausaDe(i)) * i.qtd, 0) / 60) * 10) / 10).toLocaleString("pt-PT")} h` });
  }

  const chave = (i: ItemProposta) => (s === "limpeza" ? (i.m2 != null ? i.detalhe : "") : s === "manutencao" && i.freq ? textoFrequencia(i.freq, i.dias) : "");
  const nomes = [...new Set(itens.map(chave))];
  // agrupar só ajuda quando junta: um grupo por linha era ruído
  const agrupa = nomes.length > 1 && nomes.length < itens.length;
  const grupos = agrupa
    ? nomes.map((n): GrupoDetalhe => { const x = itens.filter((i) => chave(i) === n); return { nome: n || "Também inclui", medida: s === "limpeza" && m2(x) ? metros(m2(x)) : "", itens: x }; }).sort((a, b) => Number(a.nome === "Também inclui") - Number(b.nome === "Também inclui"))
    : itens.length ? [{ nome: "", medida: "", itens }] : [];
  return { factos, dias, comum, grupos };
}
