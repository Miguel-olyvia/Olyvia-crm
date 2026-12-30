// O orçamento a meio e os modelos da casa (23/12/2026, migração 20270170600000). O rascunho guarda-se sozinho e tem custos e margens: só o lê
// quem pode editar na BMG Services, nunca o cliente. Sem o SQL, o orçamento faz-se na mesma e o rascunho fica só neste separador.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PRECOS_BASE, lerRascunho, type AreaLevantada, type Levantado, type Orcamento, type Precos } from "@/components/bms/percurso/orcamento/contas";
import type { DadosEmpresa, Minuta } from "@/components/bms/percurso/contrato/minuta";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { nomeDoPiso } from "@/components/bms/tresd/regrasConstrucao";
import { mensagemErro, useAtivos, useEdificio, useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { toast } from "@/hooks/use-toast";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { SERVICOS, TIPO_NEGOCIO_DO_SERVICO, type Negocio, type Servico } from "@/lib/bms/tipos";

// ---------------------------------------------------------------------------------------------------------------- os modelos da casa
export interface Modelos { semSql: boolean; precos: Partial<Precos> | null; empresa: DadosEmpresa | null; minutas: Minuta[] }
export function useModelosBms(ativo = true) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "modelos"], enabled: ativo && pronto && ehMae, staleTime: 60_000,
    queryFn: async (): Promise<Modelos> => {
      try {
        const l = await lerBms<{ precos: Partial<Precos> | null; empresa: DadosEmpresa | null; minutas: Minuta[] | null } | null>(dbBms.from("bmg_beta_modelos").select("precos, empresa, minutas").eq("organization_id", org).maybeSingle());
        return { semSql: false, precos: l?.precos ?? null, empresa: l?.empresa ?? null, minutas: Array.isArray(l?.minutas) ? l.minutas : [] };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, precos: null, empresa: null, minutas: [] }; throw e; }
    },
  });
}
export const useGravarModelos = (ok: string | null) => useEscreverBms<Partial<Pick<Modelos, "precos" | "empresa" | "minutas">>, unknown>(
  (v, org) => lerBms(dbBms.from("bmg_beta_modelos").upsert({ organization_id: org, ...v }, { onConflict: "organization_id" }).select("organization_id").single()), ok);

/** Os valores de partida: os que a equipa guardou; sem eles, a média do custo por hora dos técnicos de cada empresa. */
export function usePrecosDeCasa() {
  const modelos = useModelosBms(), tecnicos = useTecnicosBeta(), empresas = useSubempresas();
  const precos = useMemo((): Precos => {
    const g = modelos.data?.precos ?? {}, taxas: Partial<Record<Servico, number>> = { ...g.taxas };
    for (const { id: s } of SERVICOS) {
      if (taxas[s]) continue;
      const emp = empresas.data?.find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[s])?.id;
      const l = (tecnicos.data ?? []).filter((t) => emp && t.empresa_id === emp && Number(t.custo_hora) > 0).map((t) => Number(t.custo_hora));
      if (l.length) taxas[s] = Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 100) / 100;
    }
    return { taxas, ritmo: g.ritmo ?? PRECOS_BASE.ritmo, margem: g.margem ?? PRECOS_BASE.margem };
  }, [modelos.data, tecnicos.data, empresas.data]);
  // sem os técnicos o orçamento abre na mesma: pede-se o custo da hora à mão
  return { precos, guardados: modelos.data?.precos ?? null, semSql: modelos.data?.semSql ?? false, aLer: modelos.isLoading || tecnicos.isLoading || empresas.isLoading, erro: modelos.data === undefined ? modelos.error : null, refetch: modelos.refetch };
}

// ---------------------------------------------------------------------------------------------------------------- o levantamento
/** O que há no edifício do negócio: as salas do desenho em 3D (sem desenho, os espaços), os equipamentos e os postos. */
export function useLevantado(n: Negocio, ativo: boolean) {
  const id = ativo ? n.edificio_id ?? undefined : undefined, ativos = useAtivos(id), edificio = useEdificio(id), planta = usePlantaEdificio(id);
  const levantado = useMemo((): Levantado | null => {
    if (!id || !ativos.data || !planta.data) return null;
    const vivos = new Set(ativos.data.map((a) => a.id));
    const salas: AreaLevantada[] = (planta.data.construcao?.pisos ?? []).flatMap((p) => p.salas.map((s) => ({ id: `s:${s.id}`, nome: s.nome, piso: nomeDoPiso(p), m2: Math.round(s.larg * s.prof * 10) / 10, ativo: s.ativoId && vivos.has(s.ativoId) ? s.ativoId : null })));
    // num negócio de equipamentos novos, orçamentam-se só esses: os outros já têm contrato
    const soNovos = n.origem === "edificio";
    return {
      edificio: edificio.data?.nome ?? "",
      areas: salas.length ? salas : ativos.data.filter((a) => a.tipo === "espaco").map((a) => ({ id: a.id, nome: a.nome, piso: a.piso, m2: a.area_m2 == null ? null : Number(a.area_m2), ativo: a.id })),
      equipamentos: ativos.data.filter((a) => a.tipo === "equipamento" && (!soNovos || a.negocio_id === n.id)),
      postos: ativos.data.filter((a) => a.tipo === "posto" && (!soNovos || a.negocio_id === n.id)),
    };
  }, [id, ativos.data, edificio.data, planta.data, n.origem, n.id]);
  // um desenho que não se leu todo não serve para dizer que uma sala deixou de existir
  return {
    levantado, incerto: !!planta.data && (planta.data.ilegivel || planta.data.incompleta), aLer: !!id && (ativos.isLoading || edificio.isLoading || planta.isLoading), erro: id && !levantado ? ativos.error ?? edificio.error ?? planta.error : null,
    refetch: () => { void ativos.refetch(); void edificio.refetch(); void planta.refetch(); },
  };
}

// ---------------------------------------------------------------------------------------------------------------- o rascunho
/** Os negócios que não passam pelo levantamento: os de uma só vez e os orçamentos livres. */
export function useNegociosUnicos() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "unicos"], enabled: pronto && ehMae, staleTime: 15_000,
    queryFn: async (): Promise<{ unicos: Set<string>; livres: Set<string> }> => {
      const de = async (campo: string) => new Set((await lerBms<{ negocio_id: string }[]>(dbBms.from("bmg_beta_orcamentos").select("negocio_id").eq("organization_id", org).eq(campo, "true").limit(2000))).map((l) => l.negocio_id));
      try { const [unicos, livres] = await Promise.all([de("dados->unico->>ativo"), de("dados->>livre")]); return { unicos, livres }; }
      catch (e) { if (faltaSqlDoPercurso(e)) return { unicos: new Set(), livres: new Set() }; throw e; }
    },
  });
}

interface LinhaRascunho { dados: unknown; versao: number }
/** Numa base sem o SQL, o que se escreveu não se perde ao fechar a janela (só ao fechar a página). */
const emMemoria = new Map<string, Orcamento>();
/** O que não chegou à base ao fechar a janela, com a versão por cima da qual se escreveu. */
const porGuardar = new Map<string, { o: Orcamento; versao: number | null }>();
/** O que ainda vai a caminho da base, por negócio: quem abre outra vez espera por isso antes de ler. */
const aCaminho = new Map<string, Promise<unknown>>();
let aberturas = 0;
export function useRascunho(negocioId: string) {
  // cada abertura lê de novo: o que ficou em memória da última vez pode já não ser o que lá está
  const { org } = useEscopoBms(), [abertura] = useState(() => ++aberturas);
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rascunho", negocioId, abertura], enabled: !!org, staleTime: 0, gcTime: 0,
    queryFn: async (): Promise<{ semSql: boolean; orcamento: Orcamento | null; versao: number | null }> => {
      await aCaminho.get(negocioId);
      try {
        const l = await lerBms<LinhaRascunho | null>(dbBms.from("bmg_beta_orcamentos").select("dados, versao").eq("negocio_id", negocioId).maybeSingle());
        const versao = l?.versao ?? null, meu = porGuardar.get(negocioId);
        // o que ficou por guardar volta, a não ser que alguém tenha escrito por cima entretanto
        return { semSql: false, orcamento: meu && meu.versao === versao ? meu.o : lerRascunho(l?.dados), versao };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, orcamento: emMemoria.get(negocioId) ?? null, versao: null }; throw e; }
    },
  });
}

export type EstadoRascunho = "guardado" | "a_guardar" | "erro" | "conflito";
const ESPERA_MS = 900;
/** Guarda sozinho, um pouco depois de se parar de escrever. Se outra pessoa guardou entretanto, para e avisa em vez de apagar o trabalho dela. */
export function useGuardarRascunho(negocioId: string, inicio: { semSql: boolean; versao: number | null }) {
  const { org } = useEscopoBms(), qc = useQueryClient();
  const [estado, setEstado] = useState<EstadoRascunho>("guardado"), [erro, setErro] = useState<string | null>(null);
  const versao = useRef(inicio.versao), fila = useRef<Orcamento | null>(null), relogio = useRef<number>(), aGravar = useRef<Promise<boolean> | null>(null), parado = useRef(false);

  const gravar = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(relogio.current);
    while (aGravar.current) await aGravar.current;
    const o = fila.current;
    if (!o) return !parado.current;
    fila.current = null;
    if (inicio.semSql) { emMemoria.set(negocioId, o); setEstado("guardado"); return true; }
    if (parado.current) return false;
    const p = (async () => {
      try {
        const linhas = versao.current == null
          ? await lerBms<{ versao: number }[]>(dbBms.from("bmg_beta_orcamentos").insert({ negocio_id: negocioId, organization_id: org, dados: o }).select("versao"))
          : await lerBms<{ versao: number }[]>(dbBms.from("bmg_beta_orcamentos").update({ dados: o }).eq("negocio_id", negocioId).eq("versao", versao.current).select("versao"));
        if (!linhas.length) { parado.current = true; setEstado("conflito"); return false; }
        versao.current = linhas[0]!.versao; porGuardar.delete(negocioId); setErro(null); setEstado(fila.current ? "a_guardar" : "guardado"); return true;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") { parado.current = true; setEstado("conflito"); return false; }
        fila.current ??= o; setErro(mensagemErro(e)); setEstado("erro"); return false;
      }
    })();
    aGravar.current = p;
    try { return await p; } finally { aGravar.current = null; }
  }, [negocioId, org, inicio.semSql]);

  const guardar = useCallback((o: Orcamento) => {
    fila.current = o;
    if (parado.current) return;
    setEstado("a_guardar");
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => void gravar(), ESPERA_MS);
  }, [gravar]);
  // o que ficou por guardar da última vez segue logo que se volta a abrir
  useEffect(() => { const meu = porGuardar.get(negocioId); if (meu && meu.versao === versao.current) guardar(meu.o); }, [guardar, negocioId]);
  /** Ficar com o que está neste ecrã, por cima do que a outra pessoa guardou. */
  const ficarComEste = useCallback(async (o: Orcamento) => {
    try {
      const l = await lerBms<{ versao: number } | null>(dbBms.from("bmg_beta_orcamentos").select("versao").eq("negocio_id", negocioId).maybeSingle());
      versao.current = l?.versao ?? null; parado.current = false; fila.current = o; await gravar();
    } catch (e) { setErro(mensagemErro(e)); setEstado("erro"); parado.current = false; }
  }, [gravar, negocioId]);

  // ao fechar, o que ainda não seguiu segue já; e quem abrir a seguir lê o que ficou
  useEffect(() => () => {
    const p = gravar().then((ok) => {
      if (ok || parado.current || !fila.current) return;
      porGuardar.set(negocioId, { o: fila.current, versao: versao.current });
      toast({ title: "O orçamento não ficou guardado", description: "Volta a abri-lo neste separador para o guardar. Se fechares a página, perde-se o que mudaste.", variant: "destructive" });
    });
    // o Pipeline tem de saber se este negócio passou a ser (ou deixou de ser) um trabalho de uma só vez
    void p.finally(() => qc.invalidateQueries({ queryKey: [CHAVE_BMS, org, "unicos"] }));
    aCaminho.set(negocioId, p);
    void p.finally(() => { if (aCaminho.get(negocioId) === p) aCaminho.delete(negocioId); });
  }, [gravar, negocioId, org, qc]);
  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => { if (fila.current && !inicio.semSql && !parado.current) { void gravar(); e.preventDefault(); } };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [gravar, inicio.semSql]);
  return { estado, erro, guardar, gravarJa: gravar, ficarComEste };
}
