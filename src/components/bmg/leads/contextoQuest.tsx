// BMG-Services (F2b, 16/12): o questionário configurável dentro da ficha da lead (bmg_quest_ler_lead, presa à versão da lead).
// Guarda as respostas otimistas (para as condições de visibilidade reagirem ao vivo, antes de a ficha voltar a ler-se), e liga cada
// campo a bmg_quest_responder com UMA pergunta de cada vez (gravação automática, indicador e Ctrl+Z como os outros campos).
// As linhas repetíveis (zonas, tarefas, fotografias) acrescentam-se e removem-se pelas RPC próprias.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PerguntaQuest, QuestionarioLead, QuestLead, SeccaoLead, ValorQuest, ChaveQuestionario } from "@/hooks/bmg/tiposQuest";
import { rpcLinhaAdicionar, rpcLinhaRemover, rpcResponder, useGravacao } from "./autoGravar";
import { useFicha } from "./contextoFicha";
import { textoDe, valorDe, type FontePerguntas } from "./perguntas";
import { indexar, perguntaVisivel, seccaoVisivel, type CtxVisibilidade } from "./visibilidadeQuest";

const chaveResp = (p: string, linha: string | null) => `${p}|${linha ?? ""}`;

interface CtxQuest {
  q: QuestLead | null;
  carregando: boolean;
  erro: unknown;
  questionario: (c: ChaveQuestionario) => QuestionarioLead | null;
  vis: CtxVisibilidade;
  fonte: (qn: QuestionarioLead) => FontePerguntas;
  seccaoVisivel: (s: SeccaoLead) => boolean;
  perguntasVisiveis: (s: SeccaoLead, linha: string | null) => PerguntaQuest[];
  adicionarLinha: (s: SeccaoLead, nome: string) => void;
  removerLinha: (s: SeccaoLead, linha: string, nome: string) => void;
}

const Ctx = createContext<CtxQuest | null>(null);

export function QuestProvider({ id, q, carregando, erro, children }: {
  id: string; q: QuestLead | null; carregando: boolean; erro: unknown; children: ReactNode;
}) {
  const g = useGravacao();
  const { servicos } = useFicha();
  // As respostas otimistas: valem até a ficha voltar a ler-se depois de a gravação acabar (ou até o servidor recusar).
  const [otimistas, setOtimistas] = useState<Record<string, { v: ValorQuest; feita: boolean }>>({});
  useEffect(() => {
    setOtimistas((o) => Object.fromEntries(Object.entries(o).filter(([, x]) => !x.feita)));
  }, [q]);

  const servidor = useMemo(() => {
    const m = new Map<string, { v: ValorQuest; oculta: boolean }>();
    for (const qn of q?.questionarios ?? []) {
      for (const s of qn.seccoes) {
        if (s.modo === "simples") for (const p of s.perguntas) m.set(chaveResp(p.id, null), { v: p.resposta ?? null, oculta: !!p.oculta });
        else {
          for (const l of s.linhas) {
            // F2f: os «outros sistemas» (secção de linhas fixas) respondem-se pelo id
            const ref = s.modo === "linhas" ? l.chave ?? l.id : l.id;
            for (const p of s.perguntas) {
              const c = l.respostas?.[p.chave];
              m.set(chaveResp(p.id, ref), { v: c?.valor ?? null, oculta: !!c?.oculta });
            }
          }
        }
      }
    }
    return m;
  }, [q]);

  const otimRef = useRef(otimistas);
  otimRef.current = otimistas;
  const valor = useCallback((p: PerguntaQuest, linha: string | null): ValorQuest => {
    const k = chaveResp(p.id, linha);
    return k in otimRef.current ? otimRef.current[k]!.v : servidor.get(k)?.v ?? null;
  }, [servidor]);

  const todas = useMemo(() => (q?.questionarios ?? []).flatMap((qn) => qn.seccoes), [q]);
  const indice = useMemo(() => indexar(todas), [todas]);
  const servicosVis = useMemo(() => ["S1", ...servicos], [servicos]);
  // O contexto muda quando muda uma resposta otimista (para as condições se reavaliarem).
  const vis = useMemo<CtxVisibilidade>(() => ({ indice, servicos: servicosVis, valor }), [indice, servicosVis, valor, otimistas]); // eslint-disable-line react-hooks/exhaustive-deps

  const fonte = useCallback((qn: QuestionarioLead): FontePerguntas => ({
    texto: (p, linha) => textoDe(p, valor(p, linha)),
    oculta: (p, linha) => { const k = chaveResp(p.id, linha); return !(k in otimRef.current) && !!servidor.get(k)?.oculta; },
    pode: (p) => qn.pode_responder && (!p.so_custos || !!q?.permissoes.ve_custos),
    gravar: (p, linha) => async (novo, ant) => {
      const atual = valor(p, linha);
      const vNovo = valorDe(p, novo, atual);
      const vAnt = valorDe(p, ant, atual);
      const k = chaveResp(p.id, linha);
      setOtimistas((o) => ({ ...o, [k]: { v: vNovo, feita: false } }));
      try {
        await g.executar({
          rotulo: `${qn.titulo} · ${p.rotulo}`,
          chamar: () => rpcResponder(id, p.id, vNovo, linha),
          desfazer: () => rpcResponder(id, p.id, vAnt, linha),
        });
        setOtimistas((o) => (o[k] ? { ...o, [k]: { ...o[k]!, feita: true } } : o));
      } catch (e) {
        setOtimistas((o) => { const { [k]: _x, ...resto } = o; return resto; });
        throw e;
      }
    },
  }), [g, id, q, servidor, valor]);

  const valor_: CtxQuest = {
    q, carregando, erro,
    questionario: (c) => q?.questionarios.find((x) => x.chave === c) ?? null,
    vis,
    fonte,
    seccaoVisivel: (s) => seccaoVisivel(s, vis),
    perguntasVisiveis: (s, linha) => s.perguntas.filter((p) => perguntaVisivel(p, s, vis, linha)),
    adicionarLinha: (s, nome) => {
      let nova: string | null = null;
      void g.executar({
        rotulo: `${s.titulo}: ${nome.toLocaleLowerCase("pt")} acrescentada`,
        chamar: async () => { const r = await rpcLinhaAdicionar(id, s.id); nova = r?.id ?? null; },
        desfazer: async () => { if (nova) await rpcLinhaRemover(id, nova); },
      }).catch(() => undefined);
    },
    removerLinha: (s, linha, nome) => {
      void g.executar({ rotulo: `${s.titulo}: ${nome.toLocaleLowerCase("pt")} removida`, chamar: () => rpcLinhaRemover(id, linha) }).catch(() => undefined);
    },
  };
  return <Ctx.Provider value={valor_}>{children}</Ctx.Provider>;
}

export function useQuestFicha(): CtxQuest {
  const c = useContext(Ctx);
  if (!c) throw new Error("useQuestFicha fora de QuestProvider");
  return c;
}
