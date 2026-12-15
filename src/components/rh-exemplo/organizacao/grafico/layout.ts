/**
 * O desenho do organograma (vista «Organograma» da página «Organização»), em contas puras: a posição de cada nó da MESMA
 * árvore de `construirArvore` (nada é lido de novo), de cima para baixo. Grupo > Empresas > Filiais > Centros lado a lado,
 * cada pai centrado por cima dos filhos; as PESSOAS de um centro (ou de «Sem centro atribuído») ficam empilhadas por baixo
 * dele, e quem reporta a uma chefia fica por baixo dela, um pouco recuado. Os filhos de um nó fechado não se desenham.
 *
 * Devolve os nós pela ordem de apresentação da lista (a mesma de `listaVisivel`), as linhas de ligação (caminhos SVG) e o
 * tamanho total do desenho.
 */
import type { NoArvore, NoPessoa } from "@/components/rh-exemplo/organizacao/tipos";

/** Medidas do desenho, em píxeis CSS (antes do zoom). */
export const MEDIDAS = {
  /** Cartão de um nó da estrutura (grupo, empresa, filial, centro) ou de «Sem centro atribuído». */
  noLargura: 240,
  noAltura: 76,
  /** Cartão de uma pessoa. */
  pessoaLargura: 240,
  pessoaAltura: 60,
  /** Espaço entre irmãos lado a lado. */
  espacoX: 24,
  /** Espaço vertical entre um nó e a fila dos filhos (onde passam as linhas). */
  espacoY: 48,
  /** Espaço entre o nó e a primeira pessoa da pilha. */
  espacoPilha: 20,
  /** Espaço entre pessoas empilhadas. */
  espacoEntrePessoas: 14,
  /** Recuo de quem reporta a uma chefia. */
  recuo: 24,
  /** Margem à volta do desenho. */
  margem: 24,
} as const;

export type Medidas = typeof MEDIDAS;

export interface NoPosicionado {
  no: NoArvore;
  x: number;
  y: number;
  largura: number;
  altura: number;
  /** Nível na árvore (1 = grupo), para o `aria-level`. */
  nivel: number;
  paiId: string | null;
}

export interface DesenhoOrganograma {
  /** Os nós visíveis, pela ordem da lista (pai antes dos filhos, irmãos pela ordem da árvore). */
  nos: NoPosicionado[];
  /** As linhas de ligação, como caminhos SVG (`d`). */
  linhas: string[];
  largura: number;
  altura: number;
}

interface Tamanho {
  largura: number;
  altura: number;
}

interface PessoaNaPilha {
  no: NoPessoa;
  profundidade: number;
  nivel: number;
  paiId: string;
}

const ehPessoa = (n: NoArvore): n is NoPessoa => n.tipo === "pessoa";

/** As pessoas de uma pilha pela ordem de apresentação: cada chefia seguida de quem lhe reporta (se estiver aberta). */
function pessoasDaPilha(
  pessoas: readonly NoPessoa[], abertos: ReadonlySet<string>, paiId: string, nivel: number, profundidade = 0,
): PessoaNaPilha[] {
  return pessoas.flatMap((p) => [
    { no: p, profundidade, nivel, paiId },
    ...(abertos.has(p.id) ? pessoasDaPilha(p.filhos.filter(ehPessoa), abertos, p.id, nivel + 1, profundidade + 1) : []),
  ]);
}

/** Desenha a árvore a partir da raiz, com os nós abertos indicados. */
export function desenharOrganograma(raiz: NoArvore, abertos: ReadonlySet<string>, m: Medidas = MEDIDAS): DesenhoOrganograma {
  const tamanhos = new Map<string, Tamanho>();
  const filhosVisiveis = (no: NoArvore): NoArvore[] => (abertos.has(no.id) ? no.filhos : []);

  const tamanhoDaPilha = (pilha: readonly PessoaNaPilha[]): Tamanho => ({
    largura: pilha.length === 0 ? 0 : Math.max(...pilha.map((p) => p.profundidade * m.recuo + m.pessoaLargura)),
    altura: pilha.length === 0 ? 0 : pilha.length * m.pessoaAltura + (pilha.length - 1) * m.espacoEntrePessoas,
  });

  // 1.ª passagem: o tamanho de cada subárvore (as pessoas contam dentro da pilha do pai, não aqui).
  const medir = (no: NoArvore): Tamanho => {
    const filhos = filhosVisiveis(no);
    const pilha = tamanhoDaPilha(pessoasDaPilha(filhos.filter(ehPessoa), abertos, no.id, 0));
    const outros = filhos.filter((f) => !ehPessoa(f)).map(medir);
    const filaLargura = outros.reduce((s, t) => s + t.largura, 0) + Math.max(0, outros.length - 1) * m.espacoX;
    const filaAltura = outros.reduce((s, t) => Math.max(s, t.altura), 0);
    const t: Tamanho = {
      largura: Math.max(m.noLargura, pilha.largura, filaLargura),
      altura: m.noAltura + (pilha.altura > 0 ? m.espacoPilha + pilha.altura : 0) + (outros.length > 0 ? m.espacoY + filaAltura : 0),
    };
    tamanhos.set(no.id, t);
    return t;
  };

  const nos: NoPosicionado[] = [];
  const linhas: string[] = [];

  // 2.ª passagem: cada subárvore no espaço que lhe cabe, a começar em (esquerda, topo).
  const colocar = (no: NoArvore, esquerda: number, topo: number, nivel: number, paiId: string | null): void => {
    const t = tamanhos.get(no.id) ?? { largura: m.noLargura, altura: m.noAltura };
    const centroX = esquerda + t.largura / 2;
    nos.push({ no, x: centroX - m.noLargura / 2, y: topo, largura: m.noLargura, altura: m.noAltura, nivel, paiId });
    let fundo = topo + m.noAltura;
    const filhos = filhosVisiveis(no);

    const pilha = pessoasDaPilha(filhos.filter(ehPessoa), abertos, no.id, nivel + 1);
    if (pilha.length > 0) {
      const tp = tamanhoDaPilha(pilha);
      const esquerdaPilha = centroX - tp.largura / 2;
      const topoPilha = fundo + m.espacoPilha;
      linhas.push(`M${centroX} ${fundo}V${topoPilha}`);
      const posicao = new Map<string, NoPosicionado>();
      pilha.forEach((p, i) => {
        const pos: NoPosicionado = {
          no: p.no, x: esquerdaPilha + p.profundidade * m.recuo, y: topoPilha + i * (m.pessoaAltura + m.espacoEntrePessoas),
          largura: m.pessoaLargura, altura: m.pessoaAltura, nivel: p.nivel, paiId: p.paiId,
        };
        posicao.set(p.no.id, pos);
        nos.push(pos);
        // Quem reporta a uma chefia: a linha desce pelo recuo da chefia e entra no cartão pela esquerda.
        const chefia = posicao.get(p.paiId);
        if (chefia) {
          const xLinha = chefia.x + m.recuo / 2;
          const meio = pos.y + m.pessoaAltura / 2;
          linhas.push(`M${xLinha} ${chefia.y + chefia.altura}V${meio}H${pos.x}`);
        }
      });
      fundo = topoPilha + tp.altura;
    }

    const outros = filhos.filter((f) => !ehPessoa(f));
    if (outros.length > 0) {
      const larguras = outros.map((f) => tamanhos.get(f.id)?.largura ?? m.noLargura);
      const filaLargura = larguras.reduce((s, l) => s + l, 0) + (outros.length - 1) * m.espacoX;
      const topoFila = fundo + m.espacoY;
      const meio = fundo + m.espacoY / 2;
      let x = centroX - filaLargura / 2;
      outros.forEach((f, i) => {
        const largura = larguras[i] ?? m.noLargura;
        const centroFilho = x + largura / 2;
        linhas.push(`M${centroX} ${fundo}V${meio}H${centroFilho}V${topoFila}`);
        colocar(f, x, topoFila, nivel + 1, no.id);
        x += largura + m.espacoX;
      });
    }
  };

  const total = medir(raiz);
  colocar(raiz, m.margem, m.margem, 1, null);
  return { nos, linhas, largura: total.largura + 2 * m.margem, altura: total.altura + 2 * m.margem };
}

/** Os antepassados de cada nó cujo nome contém o termo (para os abrir), e os próprios nós encontrados, pela ordem da árvore. */
export function procurarNaArvore(raiz: NoArvore, termo: string): { achados: string[]; caminho: Set<string> } {
  const alvo = normalizarTermo(termo);
  const achados: string[] = [];
  const caminho = new Set<string>();
  if (alvo === "") return { achados, caminho };
  const visitar = (no: NoArvore, antepassados: readonly string[]): void => {
    if (no.nome !== "" && normalizarTermo(no.nome).includes(alvo)) {
      achados.push(no.id);
      for (const a of antepassados) caminho.add(a);
    }
    for (const f of no.filhos) visitar(f, [...antepassados, no.id]);
  };
  visitar(raiz, []);
  return { achados, caminho };
}

/** Sem acentos, minúsculas e sem espaços nas pontas (a mesma regra da pesquisa da lista). */
export const normalizarTermo = (s: string): string => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/** O zoom permitido. */
export const ZOOM_MINIMO = 0.25;
export const ZOOM_MAXIMO = 2;

export interface Vista {
  x: number;
  y: number;
  escala: number;
}

const limitar = (s: number): number => Math.min(ZOOM_MAXIMO, Math.max(ZOOM_MINIMO, s));

/** Muda a escala mantendo parado o ponto (px, py) do ecrã (o cursor, o centro do ecrã ou o meio dos dois dedos). */
export function zoomEm(v: Vista, px: number, py: number, novaEscala: number): Vista {
  const escala = limitar(novaEscala);
  return { escala, x: px - ((px - v.x) * escala) / v.escala, y: py - ((py - v.y) * escala) / v.escala };
}

/** O desenho inteiro dentro do ecrã (nunca acima de 100 %), centrado na horizontal e encostado ao topo. */
export function ajustarAoEcra(desenho: Pick<DesenhoOrganograma, "largura" | "altura">, ecraLargura: number, ecraAltura: number): Vista | null {
  if (ecraLargura <= 0 || ecraAltura <= 0 || desenho.largura <= 0 || desenho.altura <= 0) return null;
  const escala = limitar(Math.min(1, ecraLargura / desenho.largura, ecraAltura / desenho.altura));
  return { escala, x: (ecraLargura - desenho.largura * escala) / 2, y: 0 };
}

/** A vista que põe o centro do nó no meio do ecrã, a pelo menos `escalaMinima`. */
export function centrarNo(v: Vista, no: Pick<NoPosicionado, "x" | "y" | "largura" | "altura">, ecraLargura: number, ecraAltura: number, escalaMinima = 0.9): Vista {
  const escala = limitar(Math.max(v.escala, escalaMinima));
  return {
    escala,
    x: ecraLargura / 2 - (no.x + no.largura / 2) * escala,
    y: ecraAltura / 2 - (no.y + no.altura / 2) * escala,
  };
}

/** O nó está (inteiro) à vista com a vista atual? */
export function noAVista(v: Vista, no: Pick<NoPosicionado, "x" | "y" | "largura" | "altura">, ecraLargura: number, ecraAltura: number): boolean {
  const esq = v.x + no.x * v.escala;
  const topo = v.y + no.y * v.escala;
  return esq >= 0 && topo >= 0 && esq + no.largura * v.escala <= ecraLargura && topo + no.altura * v.escala <= ecraAltura;
}
