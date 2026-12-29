// A pesquisa e os chips de filtro da lista de pessoas de RH. Funções puras. A pesquisa vê o nome, o cargo, o número interno e
// o e-mail de trabalho; o chip é o estado do acesso à plataforma (que é diferente do estado do contrato). Os números dos
// chips respeitam a pesquisa, para o utilizador ver quantas pessoas teria se mudasse de chip.
import type { EstadoContratoDerivado } from "@/components/rh-exemplo/lib/estadoContrato";
import type { EstadoAcesso, PessoaListItem } from "@/components/rh-exemplo/tipos";

export type FiltroAcesso = "todas" | EstadoAcesso;
export const FILTROS: readonly FiltroAcesso[] = ["todas", "ativo", "inativo", "convidado", "semConta"];

export type FiltroContrato = "todos" | EstadoContratoDerivado;
const ESTADOS_CONTRATO: readonly EstadoContratoDerivado[] = ["em_curso", "por_iniciar", "suspenso", "terminado", "sem_contrato"];
type ComContrato = Pick<PessoaListItem, "estado_contrato_derivado">;

/** O filtro com que a lista abre: os contratos em curso; se a empresa ainda não tem nenhum, todas as pessoas (nunca uma lista vazia). */
export const contratoPorOmissao = (pessoas: readonly ComContrato[]): FiltroContrato =>
  pessoas.some((p) => p.estado_contrato_derivado === "em_curso") ? "em_curso" : "todos";

export function porContrato<T extends ComContrato>(pessoas: readonly T[], contrato: FiltroContrato): T[] {
  return contrato === "todos" ? [...pessoas] : pessoas.filter((p) => p.estado_contrato_derivado === contrato);
}

/** As escolhas do contrato, com quantas pessoas há em cada uma: só os estados que existem (e o escolhido), e «todos» no fim. */
export function opcoesContrato(pessoas: readonly ComContrato[], escolhido: FiltroContrato): { valor: FiltroContrato; n: number }[] {
  const estados = ESTADOS_CONTRATO.map((valor) => ({ valor, n: porContrato(pessoas, valor).length })).filter((o) => o.n > 0 || o.valor === escolhido);
  return [...estados, { valor: "todos", n: pessoas.length }];
}

type ParaFiltrar = Pick<PessoaListItem, "nome_completo" | "cargo" | "numero_interno" | "email_trabalho" | "estadoAcesso">;

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** As pessoas que contêm `termo` (sem distinguir maiúsculas nem acentos) num dos campos pesquisáveis; sem termo, todas. */
export function procurar<T extends ParaFiltrar>(pessoas: readonly T[], termo: string): T[] {
  const alvo = normalizar(termo.trim());
  if (alvo === "") return [...pessoas];
  return pessoas.filter((p) =>
    [p.nome_completo, p.cargo, p.numero_interno, p.email_trabalho].some((campo) => campo != null && normalizar(campo).includes(alvo)),
  );
}

export function filtrar<T extends ParaFiltrar>(pessoas: readonly T[], termo: string, filtro: FiltroAcesso): T[] {
  const encontradas = procurar(pessoas, termo);
  return filtro === "todas" ? encontradas : encontradas.filter((p) => p.estadoAcesso === filtro);
}

/** Quantas pessoas há em cada chip, dentro do que a pesquisa já encontra. */
export function contagens<T extends ParaFiltrar>(pessoas: readonly T[], termo: string): Record<FiltroAcesso, number> {
  const encontradas = procurar(pessoas, termo);
  const por = (estado: EstadoAcesso) => encontradas.filter((p) => p.estadoAcesso === estado).length;
  return { todas: encontradas.length, ativo: por("ativo"), inativo: por("inativo"), convidado: por("convidado"), semConta: por("semConta") };
}
