// BMG-Services (fase 0): o módulo da empresa de cada entrada do menu e de cada rota. A chave de uma secção ou entrada de topo é o
// `modulo` ou, sem ele, o `id`; a de um item é o `modulo` dele ou o da secção. Com o mapa vazio (a Mudelar) tudo é visível, como hoje.
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";
import { menuSections, topLevelItems, type MenuItem, type MenuSection, type TopLevelItem } from "./menuConfig";

export const chaveSeccao = (s: Pick<MenuSection, "id" | "modulo">): string => s.modulo ?? s.id;
export const chaveTopo = (t: Pick<TopLevelItem, "id" | "modulo">): string => t.modulo ?? t.id;

export const seccaoNoMapa = (s: MenuSection, mapa: MapaModulos): boolean => moduloVisivel(chaveSeccao(s), mapa);
export const topoNoMapa = (t: TopLevelItem, mapa: MapaModulos): boolean => moduloVisivel(chaveTopo(t), mapa);
/** Um item só com o módulo próprio (o da secção já é visto em seccaoNoMapa). */
export const itemNoMapa = (i: MenuItem, mapa: MapaModulos): boolean => !i.modulo || moduloVisivel(i.modulo, mapa);

/** Um caminho do menu: o prefixo, os módulos que têm de estar ligados e o nome a mostrar no aviso. */
interface CaminhoMenu {
  prefixo: string;
  chaves: string[];
  labelKey: string;
  /** Um caminho da lista `paths` da secção (só decide se nenhuma entrada mais concreta tiver o mesmo prefixo). */
  daSeccao?: boolean;
}

/**
 * Rotas do funil de obra da Mudelar que não têm entrada no menu mas abrem por endereço ou pela ficha do /pessoas, com o módulo
 * próprio (visível por omissão; a semente BMG desliga-o). /client-orders é o endereço clássico da entrada do Inventário.
 */
export const ROTAS_COM_MODULO: readonly { prefixo: string; modulo: string; labelKey: string }[] = [
  { prefixo: "/pipeline", modulo: "negocios", labelKey: "sidebar.pipeline" },
  { prefixo: "/quotes", modulo: "orcamentos", labelKey: "sidebar.quotes" },
  { prefixo: "/proposals", modulo: "propostas", labelKey: "sidebar.proposals" },
  { prefixo: "/direct-sales", modulo: "venda-direta", labelKey: "sidebar.directSales" },
  { prefixo: "/client-contracts", modulo: "contratos-cliente", labelKey: "sidebar.contracts" },
  { prefixo: "/client-orders", modulo: "encomendas-cliente", labelKey: "sidebar.inventoryClientOrders" },
  { prefixo: "/edificios", modulo: "bmg_edificios", labelKey: "sidebar.edificios" },
  // BMLar Beta: a ficha /bmg/edificios/:id abre também pelo CRM da BMG Services (bmg_crm), não só pelos «Edifícios onde trabalham».
  { prefixo: "/bmg/edificios", modulo: "bmg_crm", labelKey: "sidebar.bmgClientes" },
  // Os atalhos e endereços guardados do catálogo abrem na BMG Services: a rota encaminha-os para /bmg/servicos.
  { prefixo: "/catalogo/servicos", modulo: "bmg_catalogo", labelKey: "sidebar.catalogoCustos" },
];

const semPesquisa = (to: string): string => to.split("?")[0]!.split("#")[0]!;

function caminhosDoMenu(): CaminhoMenu[] {
  const lista: CaminhoMenu[] = [];
  for (const t of topLevelItems) lista.push({ prefixo: semPesquisa(t.to), chaves: [chaveTopo(t)], labelKey: t.labelKey });
  for (const s of menuSections) {
    const chave = chaveSeccao(s);
    for (const p of s.paths) lista.push({ prefixo: p, chaves: [chave], labelKey: s.labelKey, daSeccao: true });
    if (s.abreDireto) lista.push({ prefixo: semPesquisa(s.abreDireto), chaves: [chave], labelKey: s.labelKey });
    const itens = [...s.items, ...(s.subSections ?? []).flatMap((x) => x.items)];
    for (const i of itens) {
      lista.push({
        prefixo: semPesquisa(i.to),
        chaves: i.modulo ? [chave, i.modulo] : [chave],
        labelKey: i.modulo ? i.labelKey : s.labelKey,
      });
    }
  }
  for (const r of ROTAS_COM_MODULO) lista.push({ prefixo: r.prefixo, chaves: [r.modulo], labelKey: r.labelKey });
  return lista;
}

let cache: CaminhoMenu[] | null = null;
const caminhos = (): CaminhoMenu[] => (cache ??= caminhosDoMenu());

const cabe = (pathname: string, prefixo: string): boolean =>
  prefixo !== "/" && (pathname === prefixo || pathname.startsWith(prefixo.endsWith("/") ? prefixo : `${prefixo}/`));

/**
 * A rota está num módulo desligado na empresa ativa? Decide o prefixo MAIS LONGO do menu que cabe no caminho (como a secção ativa do
 * AppSidebar); com vários do mesmo comprimento (ex. /negocios no CRM e nas Operações), basta um ligado. Rotas fora do menu e /home
 * nunca se bloqueiam. Devolve o nome (labelKey) do módulo desligado, ou null se a rota pode abrir.
 */
export function rotaBloqueada(pathname: string, mapa: MapaModulos): string | null {
  const caminho = pathname.replace(/\/+$/, "") || "/";
  if (caminho === "/home" || caminho === "/") return null;
  let melhor = -1;
  let candidatos: CaminhoMenu[] = [];
  for (const c of caminhos()) {
    if (!cabe(caminho, c.prefixo)) continue;
    if (c.prefixo.length > melhor) {
      melhor = c.prefixo.length;
      candidatos = [c];
    } else if (c.prefixo.length === melhor) candidatos.push(c);
  }
  if (candidatos.length === 0) return null;
  // Com o mesmo prefixo, a entrada concreta (item, topo, rota com módulo) decide, não a lista de caminhos da secção.
  const concretos = candidatos.filter((c) => !c.daSeccao);
  if (concretos.length > 0) candidatos = concretos;
  const ligado = candidatos.some((c) => c.chaves.every((k) => moduloVisivel(k, mapa)));
  if (ligado) return null;
  // O nome do aviso: o da entrada mais concreta (a que tem módulo próprio, ex. «Negócios» e não «Operações»).
  return candidatos.reduce((a, b) => (b.chaves.length > a.chaves.length ? b : a)).labelKey;
}
