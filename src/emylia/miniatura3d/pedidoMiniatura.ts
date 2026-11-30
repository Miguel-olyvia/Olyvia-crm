// 30/11: o pedido de uma miniatura 3D para uma linha da lista de produtos (puro, sem three). O GLB próprio sai dos ids da linha (resolverGlbDaLinha); a cor e a textura saem do texto
// atributos_resumo («Rótulo: valor» separados por « · », montado pela RPC) cruzado com as definições de atributos que o Catálogo já tem; a medida sai do mesmo texto. Nada vai à base.
// As DIMENSÕES são as da ficha e as da vista de família, pelo mesmo caminho: medidaDosAtributos → modeloParaPrevia (o tipo pelo classificador, dimensoesDaMedida com eixosPorOmissao, ou
// os eixos da configuração 3D do produto se vierem) → o que o Visualizador pede ao GLB próprio (a largura, a profundidade e a altura da peça; sem medida nem medidas no nome, o tamanho do ficheiro).
// A chave identifica o desenho (GLB, cor, textura, dimensões), não o produto: dois SKUs com o mesmo Modelo, cor e medida partilham a mesma imagem.
import type { LeituraGlbs } from "../glbCatalogoCache";
import { resolverGlbDaLinha } from "../glbDoProduto";
import { urlDoGlbProprio } from "../modeloGlbDados";
import { urlDaFotoOpcao } from "../fotoOpcaoUrl";
import { hexValido } from "../planta3d/acabamentoCor3d";
import type { NoCat } from "../planta3d/catalogo3d";
import type { Eixos } from "../planta3d/eixosMedida";
import type { MedidasProduto } from "../planta3d/modelo3dProprio";
import { corDosAtributos, fotoDosAtributos, medidaDosAtributos, modeloParaPrevia, texturaDosAtributos } from "../planta3d/previaProduto3d";
import { perfilDaPrevia, textosDoProduto, type IdPerfil } from "../planta3d/vistaPrevia";
import type { LinhaPaginaProduto } from "../real/produtosPaginados";
import type { AtributoDef, AtributoProduto } from "../v2/catalogoModelo";

/** A medida do texto do resumo, em cm (a espessura só vem numa medida 3D). */
export interface MedidaMiniatura { larguraCm: number; comprimentoCm: number; espessuraCm?: number }
export interface PedidoMiniatura {
  /** identifica o desenho: GLB, cor, textura, tingir e dimensões */
  chave: string;
  glbUrl: string;
  cor?: string;
  texturaUrl?: string;
  tingir?: boolean;
  /** As dimensões que a ficha pediria ao GLB (em metros); ausente: o tamanho do ficheiro. */
  medidas?: MedidasProduto;
  /** 30/11: de onde se vê a peça (o perfil do tipo, vistaPrevia.ts): uma torneira de lavatório não se vê como uma base de duche. Ausente: a vista genérica. */
  vista?: IdPerfil;
}
/** O que a linha não traz e a ficha usa para classificar o produto (a árvore do Catálogo e o nó do produto) e, se se souber, os eixos da configuração 3D dele. */
export interface ContextoMiniatura { arvore?: readonly NoCat[]; no?: string | null; eixos?: Eixos | null }

const SEPARADOR = " · ";
const SEM_ARVORE: readonly NoCat[] = [];
const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Os atributos de lista que o texto do resumo diz, ligados às definições (rótulo e opção sem acentos nem maiúsculas, por nome ou valor). O que não se encontra ignora-se. */
export function atributosDoResumo(resumo: string | null | undefined, defs: readonly AtributoDef[] | undefined): AtributoProduto[] {
  if (!resumo || !defs?.length) return [];
  const r: AtributoProduto[] = [];
  for (const parte of resumo.split(SEPARADOR)) {
    const i = parte.indexOf(": ");
    if (i < 0) continue;
    const rotulo = sem(parte.slice(0, i)), texto = sem(parte.slice(i + 2));
    const def = defs.find((d) => d.tipo === "lista" && sem(d.nome) === rotulo);
    const opcao = def?.opcoes.find((o) => sem(o.nome) === texto || sem(o.valor) === texto);
    if (def && opcao) r.push({ atributoId: def.id, opcaoId: opcao.id });
  }
  return r;
}

// uma dimensão é um número ou um intervalo «91–100» (a RPC escreve o traço U+2013): vale o limite superior, como em medidaDosAtributos
const DIM = "(?:\\d+(?:[.,]\\d+)?\\s*–\\s*)?(\\d+(?:[.,]\\d+)?)", UNI = "\\s*(mm|cm|m)?", SEP = "\\s*[x×]\\s*";
const MEDIDA = new RegExp(`${DIM}${UNI}${SEP}${DIM}${UNI}(?:${SEP}${DIM}${UNI})?(?![a-z])`, "i");
const PARA_CM: Record<string, number> = { mm: 0.1, cm: 1, m: 100 };

/** A medida «70×100 cm» (ou «70×100×3 cm») do texto do resumo, em cm (a unidade do fim vale para todas; por omissão é cm); null se não há. */
export function medidaDoResumo(resumo: string | null | undefined): MedidaMiniatura | null {
  const m = resumo ? MEDIDA.exec(resumo) : null;
  if (!m) return null;
  const k = PARA_CM[(m[6] ?? m[4] ?? m[2] ?? "cm").toLowerCase()] ?? 1;
  const n = (s: string) => Math.round(parseFloat(s.replace(",", ".")) * k * 100) / 100;
  const largura = n(m[1]!), comprimento = n(m[3]!), espessura = m[5] !== undefined ? n(m[5]) : 0;
  if (!(largura > 0 && comprimento > 0)) return null;
  return { larguraCm: largura, comprimentoCm: comprimento, ...(espessura > 0 ? { espessuraCm: espessura } : {}) };
}

/** A medida do texto como o atributo «medida» do produto (em cm), para as funções da ficha. */
function atributoDeMedida(m: MedidaMiniatura): AtributoProduto {
  return { atributoId: "medida", medida: { tipo: m.espessuraCm ? "3D" : "2D", largura: m.larguraCm, comprimento: m.comprimentoCm, espessura: m.espessuraCm ?? null, unidade: "cm" } };
}

/** O pedido de uma linha, ou null se ela não resolve um GLB PRÓPRIO (então fica o ícone). */
export function pedidoDaLinha(l: LinhaPaginaProduto, leitura: LeituraGlbs | null, defs: readonly AtributoDef[] | undefined, contexto: ContextoMiniatura = {}): PedidoMiniatura | null {
  const r = resolverGlbDaLinha(leitura, { modeloId: l.modelo_id, categoriaId: l.categoria_id, subcategoriaId: l.subcategoria_id, modelo3d: l.modelo3d });
  const glbUrl = r ? urlDoGlbProprio(r.glb) : null;
  if (!glbUrl) return null;
  const attrs = atributosDoResumo(l.atributos_resumo, defs);
  const cor = corDosAtributos(attrs, defs);
  // a mesma ordem de Modelo3DProduto: a foto da Textura (tingida pela cor, se a há) manda sobre a foto da Cor
  const doTexto = texturaDosAtributos(attrs, defs);
  const texturaTexto = doTexto ? urlDaFotoOpcao(doTexto) : null;
  const fotoCor = !texturaTexto ? fotoDosAtributos(attrs, defs) : null;
  const texturaUrl = texturaTexto ?? (fotoCor ? urlDaFotoOpcao(fotoCor) : null);
  const tingir = !!texturaTexto && hexValido(cor);
  // as dimensões: o mesmo cálculo da ficha (o tipo pelo classificador, a medida repartida pelos eixos) e o mesmo que o Visualizador pede a um GLB próprio
  const doResumo = medidaDoResumo(l.atributos_resumo);
  const modelo = modeloParaPrevia({
    // Sem `sub`, como a ficha real (FichaProduto passa p.sub, que o catálogo real não preenche): o tipo sai do nome e do nó, igual.
    nome: l.nome, no: contexto.no ?? null, arvore: contexto.arvore ?? SEM_ARVORE,
    medida: doResumo ? medidaDosAtributos([atributoDeMedida(doResumo)]) : null, modelo3d: l.modelo3d ?? null, eixos: contexto.eixos ?? null, glbProprio: glbUrl,
  });
  const medidas: MedidasProduto | null = modelo.dimensoes.deNome
    ? { larguraM: modelo.mockup3d.largura, profundidadeM: modelo.mockup3d.profundidade, alturaM: modelo.mockup3d.altura } : null;
  // a vista lê-se dos mesmos textos que a ficha (textosDoProduto), sem a `sub` como o tipo acima; a mesma peça vista de outro lado é outra imagem, por isso entra na chave
  const vista = perfilDaPrevia(modelo.tipo, textosDoProduto({ nome: l.nome, arvore: contexto.arvore ?? SEM_ARVORE, no: contexto.no ?? null })).id;
  const mm = (v: number) => Math.round(v * 1000);
  const chave = [glbUrl, cor ?? "", texturaUrl ?? "", tingir ? "1" : "0", medidas ? `${mm(medidas.larguraM)}x${mm(medidas.profundidadeM)}x${mm(medidas.alturaM)}` : "", `v:${vista}`].join("|");
  return {
    chave, glbUrl, vista,
    ...(cor ? { cor } : {}), ...(texturaUrl ? { texturaUrl } : {}), ...(tingir ? { tingir } : {}), ...(medidas ? { medidas } : {}),
  };
}
