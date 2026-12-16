// BMG-Services (16/12): a gravação automática da ficha da lead. Cada campo guarda sozinho (debounce ~600 ms ou ao sair do campo) e
// manda SÓ o que mudou (bmg_guardar_lead, bmg_guardar_orcamento_lead, bmg_guardar_proposta e, nas perguntas configuráveis,
// bmg_quest_responder com UMA pergunta de cada vez), sem toast em cada gravação: o estado aparece no indicador «A guardar… /
// Guardado · há 3 s / Erro: tentar de novo». Se o servidor recusar, o campo volta ao valor anterior e o toast mostra a mensagem do
// servidor. Cada gravação fica numa pilha para «Desfazer» (Ctrl+Z), que reenvia o valor anterior pela mesma RPC.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { invalidarBmg, mensagemBmg, rpcBmg } from "@/hooks/bmg/rpcBmg";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import type { DadosGuardarLead } from "@/hooks/bmg/useLeads";
import type { NivelPacote, ServicoPedido } from "@/hooks/bmg/tiposF2";
import type { RespostaQuest, ValorQuest } from "@/hooks/bmg/tiposQuest";

/* ------------------------------------------------------------------ as RPC (iguais às dos hooks, sem toast de sucesso) ------------------------------------------------------------------ */

export const rpcLead = (id: string, dados: Omit<DadosGuardarLead, "id">) => rpcBmg<string>("bmg_guardar_lead", { p_dados: { id, ...dados } });
export const rpcOrcamento = (id: string, dados: { margens?: Partial<Record<NivelPacote, number>>; pacotes_ajuste?: Partial<Record<NivelPacote, ServicoPedido[]>> | null }) =>
  rpcBmg<unknown>("bmg_guardar_orcamento_lead", { p_id: id, p_dados: dados });
export const rpcProposta = (id: string, dados: { slides?: boolean[]; r2_em?: string | null }) => rpcBmg<unknown>("bmg_guardar_proposta", { p_id: id, p_dados: dados });
/** Responder a UMA pergunta do questionário (linha: chave da linha fixa ou id da linha repetível; null = secção simples). */
export const rpcResponder = (id: string, pergunta: string, valor: ValorQuest, linha: string | null) =>
  rpcBmg<RespostaQuest>("bmg_quest_responder", { p_id: id, p_pergunta: pergunta, p_valor: valor, p_linha: linha });
export const rpcLinhaAdicionar = (id: string, seccao: string) => rpcBmg<{ id: string; ordem: number }>("bmg_quest_linha_adicionar", { p_id: id, p_seccao: seccao });
export const rpcLinhaRemover = (id: string, linha: string) => rpcBmg<unknown>("bmg_quest_linha_remover", { p_id: id, p_linha: linha });

/* ------------------------------------------------------------------ o contexto da gravação ------------------------------------------------------------------ */

export type FaseGravacao = "parado" | "a-guardar" | "guardado" | "erro";

export interface OpGravar {
  /** O que mudou, em português («Zona», «Pacote Better: margem»). */
  rotulo: string;
  chamar: () => Promise<unknown>;
  /** Reenvia o valor anterior pela mesma RPC (Ctrl+Z). */
  desfazer?: () => Promise<unknown>;
}

interface EstadoGravacao {
  fase: FaseGravacao;
  em: number | null;
  rotulo: string | null;
  erro: string | null;
}

interface CtxGravacao extends EstadoGravacao {
  executar: (op: OpGravar) => Promise<void>;
  tentar: (() => void) | null;
  podeDesfazer: string | null;
  desfazer: () => Promise<void>;
  /** Regista quem tem alterações por enviar (para «Avançar» esperar por elas). Devolve a função que tira o registo. */
  registar: (despejar: () => Promise<void>) => () => void;
  /** Envia já tudo o que está à espera do debounce. */
  esvaziar: () => Promise<void>;
}

const Ctx = createContext<CtxGravacao | null>(null);

export function GravacaoProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  const [estado, setEstado] = useState<EstadoGravacao>({ fase: "parado", em: null, rotulo: null, erro: null });
  const [tentar, setTentar] = useState<(() => void) | null>(null);
  const [pilha, setPilha] = useState<{ rotulo: string; desfazer: () => Promise<unknown> }[]>([]);
  const emCurso = useRef(0);
  const pendentes = useRef(new Set<() => Promise<void>>());

  const correr = useCallback(async (op: OpGravar, guardarNaPilha: boolean) => {
    emCurso.current += 1;
    setEstado((e) => ({ ...e, fase: "a-guardar", rotulo: op.rotulo, erro: null }));
    setTentar(null);
    try {
      await op.chamar();
      if (guardarNaPilha && op.desfazer) setPilha((p) => [...p.slice(-29), { rotulo: op.rotulo, desfazer: op.desfazer! }]);
      emCurso.current -= 1;
      if (emCurso.current === 0) setEstado({ fase: "guardado", em: Date.now(), rotulo: op.rotulo, erro: null });
      await invalidarBmg(qc, org);
    } catch (e) {
      emCurso.current -= 1;
      const msg = mensagemBmg(e);
      setEstado({ fase: "erro", em: Date.now(), rotulo: op.rotulo, erro: msg });
      setTentar(() => () => { void correr(op, guardarNaPilha).catch(() => undefined); });
      toast({ title: `Não foi possível guardar: ${op.rotulo}`, description: msg, variant: "destructive" });
      throw e;
    }
  }, [qc, org]);

  const executar = useCallback((op: OpGravar) => correr(op, true), [correr]);

  const desfazer = useCallback(async () => {
    const ult = pilha[pilha.length - 1];
    if (!ult) return;
    setPilha((p) => p.slice(0, -1));
    await correr({ rotulo: `Desfeito: ${ult.rotulo}`, chamar: ult.desfazer }, false).catch(() => undefined);
  }, [pilha, correr]);

  const registar = useCallback((f: () => Promise<void>) => {
    pendentes.current.add(f);
    return () => { pendentes.current.delete(f); };
  }, []);
  const esvaziar = useCallback(async () => {
    await Promise.all([...pendentes.current].map((f) => f().catch(() => undefined)));
  }, []);

  const valor = useMemo<CtxGravacao>(() => ({
    ...estado, executar, tentar, podeDesfazer: pilha[pilha.length - 1]?.rotulo ?? null, desfazer, registar, esvaziar,
  }), [estado, executar, tentar, pilha, desfazer, registar, esvaziar]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useGravacao(): CtxGravacao {
  const c = useContext(Ctx);
  if (!c) throw new Error("useGravacao fora de GravacaoProvider");
  return c;
}

/* ------------------------------------------------------------------ um campo que grava sozinho ------------------------------------------------------------------ */

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface CampoAuto<T> {
  valor: T;
  /** Muda o valor; `imediato` grava já (cliques), senão espera ~600 ms sem mexer. */
  mudar: (v: T, imediato?: boolean) => void;
  /** Ao sair do campo: grava já (ou repõe o valor guardado se o novo não for válido). */
  sair: () => void;
  invalido: boolean;
}

/**
 * O valor local de um campo ligado ao servidor. Enquanto não há alterações por enviar, segue o servidor (depois de cada gravação a
 * ficha volta a ler-se). `gravar(novo, anterior)` lança se o servidor recusar: o campo volta a `anterior`.
 */
export function useCampoAuto<T>({ servidor, gravar, atraso = 600, valido, reporAoSair = true }: {
  servidor: T;
  gravar: (novo: T, anterior: T) => Promise<void>;
  atraso?: number;
  valido?: (v: T) => boolean;
  /** Ao sair com um valor inválido: repõe o guardado (campos simples) ou deixa ficar para completar (listas). */
  reporAoSair?: boolean;
}): CampoAuto<T> {
  const { registar } = useGravacao();
  const chave = JSON.stringify(servidor ?? null);
  const [valor, setValor] = useState<T>(servidor);
  const [invalido, setInvalido] = useState(false);
  const base = useRef<T>(servidor);
  const atual = useRef<T>(servidor);
  const sujo = useRef(false);
  const pendente = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gravarRef = useRef(gravar);
  gravarRef.current = gravar;
  const validoRef = useRef(valido);
  validoRef.current = valido;
  const reporAoSairRef = useRef(reporAoSair);
  reporAoSairRef.current = reporAoSair;

  useEffect(() => {
    if (sujo.current || pendente.current) return;
    base.current = servidor;
    atual.current = servidor;
    setValor(servidor);
    setInvalido(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  const despejar = useCallback(async (aoSair = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!sujo.current) return;
    const v = atual.current;
    const ant = base.current;
    if (validoRef.current && !validoRef.current(v)) {
      setInvalido(true);
      if (aoSair && reporAoSairRef.current) { sujo.current = false; atual.current = ant; setValor(ant); setInvalido(false); }
      return;
    }
    setInvalido(false);
    sujo.current = false;
    if (igual(v, ant)) return;
    pendente.current = true;
    try {
      await gravarRef.current(v, ant);
      base.current = v;
    } catch {
      if (!sujo.current) { atual.current = ant; setValor(ant); }
    } finally {
      pendente.current = false;
    }
  }, []);

  const despejarRef = useRef(despejar);
  despejarRef.current = despejar;
  useEffect(() => {
    const tirar = registar(() => despejarRef.current());
    return () => { tirar(); void despejarRef.current(); };
  }, [registar]);

  const mudar = useCallback((v: T, imediato = false) => {
    atual.current = v;
    setValor(v);
    sujo.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (imediato) void despejar();
    else timer.current = setTimeout(() => { void despejar(); }, atraso);
  }, [despejar, atraso]);

  const sair = useCallback(() => { void despejar(true); }, [despejar]);
  return { valor, mudar, sair, invalido };
}

/** Um valor otimista para ações de um clique (respostas ICP/SQL, diapositivos): mostra já, volta atrás se o servidor recusar. */
export function useOtimista<T>(servidor: T): [T, (v: T, gravar: () => Promise<void>) => void] {
  const chave = JSON.stringify(servidor ?? null);
  const [valor, setValor] = useState<T>(servidor);
  const pend = useRef(0);
  useEffect(() => {
    if (pend.current === 0) setValor(servidor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  const aplicar = useCallback((v: T, gravar: () => Promise<void>) => {
    setValor(v);
    pend.current += 1;
    gravar().catch(() => setValor(servidor)).finally(() => { pend.current -= 1; });
  }, [servidor]);
  return [valor, aplicar];
}
