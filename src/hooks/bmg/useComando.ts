// BMG-Services (23/12): o «Comando» (/edificios/comando) e o botão «decisões» das Equipas, da Agenda e da ficha do edifício.
//  - Leituras: as que os outros ecrãs já fazem (as mesmas chaves de cache: carteira, equipas, serviços, agenda desta semana e da seguinte,
//    ocorrências, operação, prazos dos contratos, por validar) e uma nova, bmg_ler_ausencias (só pessoa, dia e parte do dia).
//    Uma leitura que falhe não esconde o resto: fica em `falhas` e o ecrã diz o que não conseguiu ler.
//  - Escritas: uma RPC existente por item, por ordem (regrasComando.gravacao). O que falhar não trava o resto e é dito no fim.
//  - Anular: a pilha do que este separador do navegador aprovou, por empresa; desfaz pela ordem inversa.
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { toast } from "@/hooks/use-toast";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { usePermissions } from "@/hooks/usePermissions";
import { gravacao, reposicao, segundaDe, somar, type Chamada, type DadosComando, type DiaAusente, type FaltaDita, type ItemDecisao, type PessoaComando } from "@/components/bmg/comando/regrasComando";
import { comFaltas } from "@/components/bmg/comando/ensaio";
import { recusaDoRh, type PeriodoFalta } from "@/components/bmg/comando/faltaRh";
import { empresasDasEquipas } from "@/components/bmg/equipas/regrasEquipas";
import { diaLisboa } from "@/components/bmg/equipas/regrasDistribuicao";
import { PERM_BMG } from "@/components/bmg/pecas";
import { useOrgAtiva } from "./escritaBmg";
import { chaveBmg, invalidarBmg, lerTodas, mensagemBmg, opcoesLeitura, rpcBmg, type Pagina } from "./rpcBmg";
import type { LeituraEquipas } from "./tiposF4";
import type { OcorrenciaResumo } from "./tipos";
import { usePrazosContratos } from "./useContratos";
import { useCarteira } from "./useEdificios";
import { useAgenda, useOperacaoCarteira } from "./useEquipas";
import { useOrgEquipas, useServicos } from "./useServicos";
import { useContarPorValidar } from "./useValidacao";

/** Quem usa o Comando: quem já pode distribuir trabalho pelas equipas. */
export function usePodeComando(): boolean {
  const { hasPermission, loading } = usePermissions();
  return !loading && hasPermission(PERM_BMG.equipasEditar);
}

export function useComando(ativo = true) {
  const org = useOrgAtiva();
  const orgEquipas = useOrgEquipas();
  const { activeCompany } = useCompany();
  const gestora = useOrgContextoAtivo().tipoNegocio === "gestao_fm";
  const { hasPermission, loading } = usePermissions();
  const tem = (p: string) => ativo && !loading && hasPermission(p);
  const hoje = diaLisboa(), segunda = segundaDe(hoje);

  const carteira = useCarteira();
  const empresas = useMemo(() => empresasDasEquipas(activeCompany ? { id: activeCompany.id, nome: activeCompany.name } : null, gestora, carteira.edificios.flatMap((b) => b.empresas ?? [])),
    [activeCompany, gestora, carteira.edificios]);
  const equipas = useQueries({
    queries: empresas.map((e) => ({ queryKey: chaveBmg(org, "equipas", e.id), enabled: !!org && ativo, ...opcoesLeitura, queryFn: () => rpcBmg<LeituraEquipas>("bmg_ler_equipas", { p_org: e.id }) })),
  });
  const servicos = useServicos(orgEquipas, ativo);
  const agenda = useAgenda(orgEquipas, segunda, ativo), seguinte = useAgenda(orgEquipas, somar(segunda, 7), ativo);
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const ocorrencias = useQuery({
    queryKey: chaveBmg(org, "ocorrencias", "comando"), enabled: !!org && verOcorrencias, ...opcoesLeitura,
    queryFn: async () => (await lerTodas<OcorrenciaResumo>((p_limite, p_offset) =>
      rpcBmg<Pagina<OcorrenciaResumo>>("bmg_ler_ocorrencias", { p_org: org, p_filtros: { estado: "todas" }, p_limite, p_offset }), 1000)).itens,
  });
  const ausencias = useQuery({
    queryKey: chaveBmg(org, "ausencias", orgEquipas, hoje), enabled: !!org && ativo, ...opcoesLeitura, refetchOnWindowFocus: true,
    queryFn: async () => { const r = await rpcBmg<DiaAusente[]>("bmg_ler_ausencias", { p_org: orgEquipas, p_de: hoje, p_ate: somar(segunda, 13) }); return Array.isArray(r) ? r : []; },
  });
  const operacao = useOperacaoCarteira(org, ativo);
  const contratos = usePrazosContratos({ dias: 60, ativo });
  const porValidar = useContarPorValidar(tem(PERM_BMG.tarefasValidar));

  const lidas = equipas.map((q) => q.data);
  const assinatura = equipas.map((q) => q.dataUpdatedAt).join("|");
  const verEdificio = tem(PERM_BMG.edificiosVer), criarIntervencao = tem("bmg.fm.editar"), verContratos = tem(PERM_BMG.contratosVer), verAusencias = tem("hr.ausencias.view");
  const dados = useMemo<DadosComando | null>(() => {
    if (!servicos.dados || !agenda.dados) return null;
    const pessoas = lidas.flatMap((l) => (l?.pessoas ?? []).map((p) => ({ ...p, organization_id: l!.organization_id, empresa: l!.empresa })));
    const gestor = new Map(pessoas.flatMap((p) => p.edificios.filter((e) => e.funcoes.includes("gestor")).map((e) => [e.edificio_id, p.pessoa_id] as const)));
    return {
      hoje: agenda.dados.hoje ?? hoje, pessoas, servicos: servicos.dados.servicos, afetacoes: servicos.dados.afetacoes,
      blocos: [...agenda.dados.blocos, ...(seguinte.dados && seguinte.dados.inicio !== agenda.dados.inicio ? seguinte.dados.blocos : [])],
      ausencias: (ausencias.data ?? []).map((a) => ({ ...a, fraccao: Number(a.fraccao) })), ocorrencias: ocorrencias.data ?? [], operacao: operacao.dados?.edificios ?? [], prazos: contratos.prazos, porValidar,
      edificios: carteira.edificios.map((e) => ({ id: e.id, nome: e.nome, lat: e.lat, lng: e.lng, organization_id: e.organization_id, gestor_pessoa_id: gestor.get(e.id) ?? null })),
      pode: { criarIntervencao, verEdificio, verContratos, verAusencias },
    };
    // `lidas` é um array novo a cada render: muda quando muda `assinatura`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura, servicos.dados, agenda.dados, seguinte.dados, ausencias.data, ocorrencias.data, operacao.dados, contratos.prazos, porValidar, carteira.edificios, hoje, criarIntervencao, verEdificio, verContratos, verAusencias]);

  const falhas = [
    ausencias.isError ? "as ausências do RH" : null, ocorrencias.isError ? "as ocorrências" : null, operacao.erro || operacao.emPreparacao ? "a operação dos edifícios" : null,
    contratos.erro || contratos.emPreparacao ? "os prazos dos contratos" : null, seguinte.erro ? "a agenda da próxima semana" : null, equipas.some((q) => q.isError) ? "algumas equipas" : null,
  ].filter((x): x is string => !!x);
  const { ditas } = useRascunho();
  const comDitas = useMemo(() => (dados ? comFaltas(dados, ditas) : null), [dados, ditas]);
  // Sem as equipas e a agenda da próxima semana não se propõe nada: a proposta sairia errada.
  const aLer = carteira.carregando || servicos.carregando || agenda.carregando || seguinte.carregando || equipas.some((q) => q.isLoading) || ausencias.isLoading;
  return {
    dados: aLer ? null : comDitas, /** Só o que o RH já tem. */ ausenciasRh: dados?.ausencias ?? [], edificios: carteira.edificios, carregando: ativo && aLer, falhas,
    emPreparacao: servicos.emPreparacao || agenda.emPreparacao, erro: servicos.erro ?? agenda.erro ?? carteira.erro,
    recarregar: () => { void servicos.recarregar(); void agenda.recarregar(); void carteira.recarregar(); },
  };
}

/* ------------------------------------------------------------------ faltas ditas e ensaio ------------------------------------------------------------------ */

export interface LoteEnsaio { titulo: string; em: number; itens: ItemDecisao[] }
/** O que ainda não é de verdade: as faltas ditas no Comando e o ensaio («E se…?»). Fica neste separador do navegador, por empresa. */
export interface Rascunho { ditas: FaltaDita[]; ensaio: { faltas: FaltaDita[]; lotes: LoteEnsaio[] } | null }
const SEM_RASCUNHO: Rascunho = { ditas: [], ensaio: null };
const rascunhos = new Map<string, Rascunho>();

export function useRascunho() {
  const org = useOrgAtiva() ?? "";
  const r = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => rascunhos.get(org) ?? SEM_RASCUNHO);
  const mudar = (f: (r: Rascunho) => Rascunho) => { rascunhos.set(org, f(rascunhos.get(org) ?? SEM_RASCUNHO)); ouvintes.forEach((g) => g()); };
  return { ...r, mudar };
}

/* ------------------------------------------------------------------ gravar e anular ------------------------------------------------------------------ */

export interface Feito { titulo: string; n: number; em: number; desfazer: Chamada[] }
const pilhas = new Map<string, Feito[]>();
const VAZIA: Feito[] = [];
const ouvintes = new Set<() => void>();
const guardar = (org: string, l: Feito[]) => { pilhas.set(org, l.slice(0, 20)); ouvintes.forEach((f) => f()); };
export const limparFeitos = () => { pilhas.clear(); rascunhos.clear(); ouvintes.forEach((f) => f()); };

export function useAprovar() {
  const qc = useQueryClient();
  const org = useOrgAtiva() ?? "";
  const feitos = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => pilhas.get(org) ?? VAZIA);
  const [ocupado, setOcupado] = useState(false);
  const preso = useRef(false); // o duplo clique chega antes do novo render

  async function correr<T>(f: () => Promise<T>): Promise<T | undefined> {
    if (preso.current) return undefined;
    preso.current = true; setOcupado(true);
    try { return await f(); } finally { preso.current = false; setOcupado(false); await invalidarBmg(qc, org); }
  }
  /** Grava os itens por ordem. Devolve quantos ficaram feitos. */
  const aprovar = (titulo: string, itens: readonly ItemDecisao[]) => correr(async () => {
    const desfazer: Chamada[] = [], erros: string[] = [];
    let n = 0;
    for (const i of itens) {
      const c = gravacao(i);
      try {
        const r = await rpcBmg<unknown>(c.rpc, c.params), v = reposicao(i, r);
        n++; if (v) desfazer.unshift(v);
      } catch (e) { erros.push(`${i.titulo}: ${mensagemBmg(e)}`); }
    }
    if (n) guardar(org, [{ titulo, n, em: Date.now(), desfazer }, ...(pilhas.get(org) ?? [])]);
    if (erros.length) toast({ title: n ? `${n} de ${itens.length} feitas` : "Não foi possível aplicar", description: erros.slice(0, 3).join(" "), variant: "destructive" });
    else toast({ title: n === 1 ? "Mudança aplicada" : `${n} mudanças aplicadas`, description: "Já está nas Equipas, na Agenda e na ficha do edifício." });
    return n;
  });
  /** Desfaz a última aprovação. O que não se conseguir desfazer fica na pilha, para tentar de novo. */
  const anular = () => correr(async () => {
    const [ultimo, ...resto] = pilhas.get(org) ?? [];
    if (!ultimo) return;
    const ficam: Chamada[] = [], erros: string[] = [];
    for (const c of ultimo.desfazer) { try { await rpcBmg<unknown>(c.rpc, c.params); } catch (e) { ficam.push(c); erros.push(mensagemBmg(e)); } }
    guardar(org, ficam.length ? [{ ...ultimo, n: ficam.length, desfazer: ficam }, ...resto] : resto);
    if (erros.length) toast({ title: "Nem tudo foi anulado", description: erros.slice(0, 2).join(" "), variant: "destructive" });
    else toast({ title: "Anulado", description: ultimo.titulo });
  });
  return { aprovar, anular, feitos, ocupado };
}

/** Marca a falta no RH (rpc_hr_falta_marcar), um registo por período (já dividido à meia-noite). Pode anular-se aqui só com a permissão do RH para corrigir. */
export function useRegistarFalta() {
  const qc = useQueryClient(), org = useOrgAtiva() ?? "", { hasPermission } = usePermissions();
  const [ocupado, setOcupado] = useState(false), preso = useRef(false);
  const registar = async (p: PessoaComando, linhas: readonly (PeriodoFalta & { id: number })[], motivo: string) => {
    if (preso.current) return null;
    preso.current = true; setOcupado(true);
    const recusas = new Map<number, string>(), desfazer: Chamada[] = [];
    let feitas = 0;
    try {
      for (const l of linhas) {
        try {
          const id = await rpcBmg<string>("rpc_hr_falta_marcar", { _organization_id: p.organization_id, _pessoa_id: p.pessoa_id, _data: l.dia, _hora_inicio: l.inicio, _hora_fim: l.fim, _motivo_codigo: motivo });
          feitas++; desfazer.unshift({ rpc: "rpc_hr_falta_anular", params: { _falta_id: id, _motivo: "Anulada no Comando de Edifícios" } });
        } catch (e) { recusas.set(l.id, recusaDoRh(mensagemBmg(e))); }
      }
      const titulo = `Falta de ${p.nome} registada no RH`, podeAnular = hasPermission("hr.assiduidade.corrigir");
      if (feitas && podeAnular) guardar(org, [{ titulo, n: feitas, em: Date.now(), desfazer }, ...(pilhas.get(org) ?? [])]);
      if (feitas && !recusas.size) toast({ title: titulo, description: podeAnular ? "Pode anulá-la em «O que já foi feito»." : "Se foi engano, peça ao RH para a anular." });
      return { feitas, recusas };
    } finally { preso.current = false; setOcupado(false); await invalidarBmg(qc, org); }
  };
  return { registar, ocupado };
}

/* ------------------------------------------------------------------ dispensadas ------------------------------------------------------------------ */

const chaveDispensadas = (org: string | null) => `bmg-comando-dispensadas:${org ?? ""}`;
const lerDispensadas = (org: string | null): string[] => { try { const x = JSON.parse(localStorage.getItem(chaveDispensadas(org)) ?? "[]"); return Array.isArray(x) ? x.filter((k) => typeof k === "string") : []; } catch { return []; } };
/** As decisões que esta pessoa pôs de lado, neste navegador. O id traz o conteúdo: se a decisão mudar, volta a aparecer. */
export function useDispensadas() {
  const org = useOrgAtiva();
  const [v, setV] = useState(() => ({ org, l: lerDispensadas(org) }));
  const l = v.org === org ? v.l : lerDispensadas(org);
  const mudar = (n: string[]) => { setV({ org, l: n }); try { localStorage.setItem(chaveDispensadas(org), JSON.stringify(n.slice(-200))); } catch { /* sem armazenamento */ } };
  return { dispensadas: l, dispensar: (id: string) => mudar([...l, id]), repor: () => mudar([]) };
}
