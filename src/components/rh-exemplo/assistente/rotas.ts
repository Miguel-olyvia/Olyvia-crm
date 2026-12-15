/**
 * Assistente do RH · onde o botão aparece e para onde as respostas podem levar. Puro.
 *
 * SÓ NAS PÁGINAS DE GESTÃO
 * ------------------------
 * Lista FECHADA das páginas de gestão do RH (as de `menuConfig.ts` › Recursos Humanos, mais as configurações). Fora dela o
 * botão não aparece: «A minha área» (`/rh-exemplo/ausencias`, `/assiduidade`, `/documentos`, `/meus-equipamentos`,
 * `/minhas-denuncias`, e o que vier com «meu/minha» no nome), o portal público (`/rh-exemplo/portal-colaborador/:token`),
 * o convite público (`/rh-exemplo/admissao/:token`) e os redirecionamentos. Uma página nova do RH só ganha o botão quando
 * entra aqui de propósito.
 *
 * LIGAÇÕES NAS RESPOSTAS
 * ----------------------
 * Só os caminhos internos que começam por `/rh-exemplo/` (o mapa da Edge inclui também «A minha área»), com uma pesquisa
 * simples (`?tab=…&dominio=…`). Tudo o resto fica texto: nunca um endereço externo, nunca `javascript:`, nunca o portal
 * público nem o convite por token.
 */

/** Os caminhos exatos das páginas de gestão (sem `/` final). */
const PAGINAS_DE_GESTAO: readonly string[] = [
  "/rh-exemplo/pessoas",
  "/rh-exemplo/assiduidade-e-ausencias",
  "/rh-exemplo/centros",
  "/rh-exemplo/organizacao",
  "/rh-exemplo/documentos/modelos",
  "/rh-exemplo/processamento-salarial",
  "/rh-exemplo/custos",
  "/rh-exemplo/admissao",
  "/rh-exemplo/admissao/configuracao",
  "/rh-exemplo/contratos/configuracao",
  "/rh-exemplo/denuncias",
];

/** A ficha de uma pessoa (`/rh-exemplo/pessoas/:id`). */
const FICHA = /^\/rh-exemplo\/pessoas\/[A-Za-z0-9-]{1,64}$/;

const semBarraFinal = (caminho: string): string => (caminho.length > 1 ? caminho.replace(/\/+$/, "") : caminho);

/** O botão do Assistente do RH aparece nesta página? */
export function ehPaginaDeGestaoRh(pathname: string): boolean {
  const caminho = semBarraFinal(pathname);
  return PAGINAS_DE_GESTAO.includes(caminho) || FICHA.test(caminho);
}

const PESQUISA = /^[A-Za-z0-9_=&.%-]{0,200}$/;
const CAMINHO_INTERNO = /^\/rh-exemplo(\/[A-Za-z0-9_-]{1,64}){1,4}\/?$/;

/** As páginas públicas por link (sem sessão): nunca se liga a elas a partir de uma resposta. */
function ehPaginaPublica(caminho: string): boolean {
  const c = semBarraFinal(caminho);
  if (c.startsWith("/rh-exemplo/portal-colaborador/")) return true;
  return /^\/rh-exemplo\/admissao\/[^/]+$/.test(c) && c !== "/rh-exemplo/admissao/configuracao";
}

/**
 * A ligação de uma resposta, se for para uma página interna do RH: devolve o caminho limpo para o `navigate`, ou `null`
 * (e a ligação fica texto).
 */
export function ligacaoPermitida(href: string): string | null {
  const h = href.trim();
  if (!h.startsWith("/rh-exemplo/") || h.length > 300) return null;
  const [caminho, pesquisa = "", ...resto] = h.split("?");
  if (resto.length > 0 || caminho.includes("#") || pesquisa.includes("#")) return null;
  if (!CAMINHO_INTERNO.test(caminho) || ehPaginaPublica(caminho)) return null;
  if (!PESQUISA.test(pesquisa)) return null;
  const limpo = semBarraFinal(caminho);
  return pesquisa ? `${limpo}?${pesquisa}` : limpo;
}

/** Os caminhos que o assistente conhece, para as instruções do modelo e para as ferramentas. */
export const CAMINHOS_RH = {
  pessoas: "/rh-exemplo/pessoas",
  ficha: (pessoaId: string) => `/rh-exemplo/pessoas/${pessoaId}`,
  fichaContratos: (pessoaId: string) => `/rh-exemplo/pessoas/${pessoaId}?aba=contratos`,
  admissoes: "/rh-exemplo/pessoas?tab=admissoes",
  cargos: "/rh-exemplo/pessoas?tab=cargos",
  contratosATerminar: "/rh-exemplo/pessoas?tab=contratos",
  ausenciasAprovacoes: "/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=aprovacoes",
  ausenciasMapa: "/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=organizacao",
  assiduidade: "/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade",
  filaHorasExtra: "/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade&fila_tipo=hora_extra",
  filaDesvios: "/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade&fila_tipo=desvio_a_validar",
  filaJustificacoes: "/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade&fila_tipo=justificacao",
  filaAlertas: "/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade&fila_tipo=alerta",
  calculoDoMes: "/rh-exemplo/processamento-salarial?tab=calculo",
  custos: "/rh-exemplo/custos",
  organizacao: "/rh-exemplo/organizacao",
  centros: "/rh-exemplo/centros",
} as const;
