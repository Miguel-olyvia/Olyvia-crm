// 10/12/2026 (Rúben: gerir os acessos à Olyvia a partir do detalhe do técnico, no Estúdio da obra › Equipa › «As equipas»).
// O estado do acesso de UMA pessoa, lido das duas fontes que a área «Acessos à Olyvia» já usa: a lista dos acessos
// (acessosTecnicos.listarAcessos: técnicos de fora, primeira entrada, contas) e a conta da empresa (contasEquipa.ContaDaEquipa).
// Aqui só as regras puras e o contrato da secção; quem fala com a base é
// components/utilizadores-perfis/hooks/useAcessoDoTecnico.ts (as mesmas funções da área dos acessos, sem regras novas).
import { useMemo, useState } from "react";
import type { AcessoTecnico } from "./acessosTecnicos";
import { mesmoEmail, type ContaDaEquipa, type FuncaoConta, type Resultado } from "./contasEquipa";

/** Os quatro estados que a secção mostra. */
export type EstadoDoAcesso = "sem" | "convite" | "ativo" | "desativado";

export interface AcessoLido {
  estado: EstadoDoAcesso;
  /** «fora»: acesso de técnico de fora (só o seu dia e a agenda); «empresa»: conta da empresa com uma função. */
  tipo: "fora" | "empresa" | null;
  email: string;
  /** O nome da função (ou «Técnico de fora»); vazio sem acesso. */
  funcao: string;
  funcaoId: string | null;
  /** A frase do estado: o prazo do link, quando entrou, o que aconteceu. */
  detalhe: string;
  /** O link pedido ainda está por abrir (ou passou do prazo). */
  linkPorAbrir: boolean;
  podeMudarFuncao: boolean;
  podeDesativar: boolean;
  contaId: string | null;
}

export const ROTULO_ESTADO: Record<EstadoDoAcesso, string> = {
  sem: "Sem acesso",
  convite: "Convite enviado",
  ativo: "Ativo",
  desativado: "Desativado",
};

export const FUNCAO_TECNICO_FORA = "Técnico de fora";

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long" });

/** O estado do acesso de uma pessoa. `a` é a linha dela na lista dos acessos; `conta`, a conta da empresa pelo e-mail dessa linha. */
export function lerAcesso(a: AcessoTecnico | null | undefined, conta: ContaDaEquipa | null | undefined, agora: Date = new Date()): AcessoLido {
  const passou = (iso: string | null) => !!iso && new Date(iso) < agora;
  const base: AcessoLido = {
    estado: "sem", tipo: null, email: a?.email ?? "", funcao: "", funcaoId: null, detalhe: "Ainda não entra na Olyvia.",
    linkPorAbrir: false, podeMudarFuncao: false, podeDesativar: false, contaId: null,
  };
  if (!a) return base;

  if (a.tipo === "tecnico_fora" && a.estado !== "conta") {
    const fora = { ...base, tipo: "fora" as const, funcao: FUNCAO_TECNICO_FORA };
    if (a.estado === "tirado") return { ...base, detalhe: "O acesso foi tirado. Pode dar-lhe outro." };
    if (a.estado === "pendente") {
      return {
        ...fora, estado: "convite", linkPorAbrir: true, podeDesativar: true,
        detalhe: passou(a.expiraEm) ? "O link passou do prazo. Mande outro." : `Link por abrir${a.expiraEm ? ` · vale até ${dataCurta(a.expiraEm)}` : ""}.`,
      };
    }
    return { ...fora, estado: "ativo", podeDesativar: true, detalhe: a.ultimoAcesso ? `Entrou a ${dataCurta(a.ultimoAcesso)}.` : "Já escolheu a password." };
  }

  // conta da empresa (com ou sem link da primeira entrada)
  const empresa: AcessoLido = {
    ...base, tipo: "empresa", email: conta?.email || a.email,
    funcao: conta?.funcaoNome ?? a.contaPropria ?? "", funcaoId: conta?.funcaoId ?? null,
    contaId: conta?.utilizadorId ?? null, podeMudarFuncao: !!conta?.podeMudarFuncao, podeDesativar: !!conta?.podeDesativar,
  };
  if (conta && !conta.ativa) return { ...empresa, estado: "desativado", podeMudarFuncao: false, detalhe: "Não entra na Olyvia. As tarefas e as horas ficaram." };
  // a mesma regra do grupo «Têm conta e nunca entraram» da área dos acessos
  const nunca = !a.ultimoAcesso && (a.tipo === "conta" || (a.tipo === "primeira_entrada" && a.estado !== "ativo"));
  if (nunca) {
    const porAbrir = a.tipo === "primeira_entrada" && a.estado === "pendente";
    return {
      ...empresa, estado: "convite", linkPorAbrir: porAbrir,
      detalhe: porAbrir
        ? (passou(a.expiraEm) ? "O link da primeira entrada passou do prazo. Mande outro." : `Link da primeira entrada por abrir${a.expiraEm ? ` · vale até ${dataCurta(a.expiraEm)}` : ""}.`)
        : "Tem conta e ainda não escolheu a password. Mande-lhe o link da primeira entrada.",
    };
  }
  return { ...empresa, estado: "ativo", detalhe: a.ultimoAcesso ? `Entrou a ${dataCurta(a.ultimoAcesso)}.` : "Já escolheu a password." };
}

/** 10/12 (Rúben: «só a partir do email é que é possível gerar o acesso»): quando o e-mail da ficha não é o e-mail com que a pessoa
 *  entra na Olyvia. O login não muda sozinho: diz-se a diferença e o que fazer. Null quando não há diferença (ou não há acesso). */
export function diferencaDeEmail(a: AcessoLido, emailFicha: string): { ficha: string; entra: string; comoResolver: string } | null {
  if (a.estado === "sem" || !a.email || !emailFicha.trim() || mesmoEmail(a.email, emailFicha)) return null;
  return {
    ficha: emailFicha.trim(), entra: a.email,
    comoResolver: a.tipo === "fora"
      ? "Para passar a entrar com o e-mail da ficha, tire o acesso e dê-o outra vez. Ou volte a pôr na ficha o e-mail com que entra."
      : "O e-mail de entrada muda-se na conta, em Utilizadores e perfis. Ou volte a pôr na ficha o e-mail com que entra.",
  };
}

/** O protótipo (sem base): /prototipo, sem empresa ativa. */
export const noPrototipo = (): boolean => typeof window !== "undefined" && window.location.pathname.startsWith("/prototipo");

/** O link que sai de uma ação: o do técnico de fora ou o da primeira entrada. */
export interface LinkDado { url: string; primeira: boolean }
export type ResultadoLink = { ok: true; link?: LinkDado; aviso?: string } | { ok: false; erro: string };

/** O que a secção precisa: o estado e as ações. Null = quem vê não gere acessos (a secção não aparece). */
export interface FonteAcesso {
  aLer: boolean;
  erro: string | null;
  acesso: AcessoLido;
  /** As funções da empresa que se podem dar (sem o técnico de fora, que é a opção vazia). */
  funcoes: readonly FuncaoConta[];
  /** Pode dar contas da empresa (além do acesso de técnico de fora). */
  podeDarConta: boolean;
  empresa: string;
  /** Dados de exemplo (protótipo): nada é gravado. */
  exemplo?: boolean;
  /** funcaoId vazio = técnico de fora. O e-mail é sempre o da ficha do técnico. */
  darAcesso: (p: { email: string; funcaoId: string }) => Promise<ResultadoLink>;
  /** Outro link: o do técnico de fora (para o mesmo e-mail) ou o da primeira entrada. */
  novoLink: () => Promise<ResultadoLink>;
  mudarFuncao: (funcaoId: string) => Promise<Resultado>;
  /** Técnico de fora: tira o acesso; conta da empresa: desativa-a. */
  desativar: () => Promise<Resultado>;
  reativar: () => Promise<Resultado>;
  recarregar: () => void;
}

export const FUNCOES_DE_EXEMPLO: readonly FuncaoConta[] = [
  { id: "ex-gestor", nome: "Gestor de obra", codigo: "gestor_obra" },
  { id: "ex-supervisor", nome: "Supervisor de obra", codigo: "supervisor_obra" },
  { id: "ex-tecnico", nome: "Técnico de obra", codigo: "tecnico_obra" },
];

/** O protótipo (sem base): o mesmo fluxo, em memória, para se ver e testar. Nada sai daqui. */
export function useAcessoDeExemplo(nome: string, origem = typeof window !== "undefined" ? window.location.origin : ""): FonteAcesso {
  const [a, setA] = useState<AcessoTecnico | null>(null);
  const [conta, setConta] = useState<ContaDaEquipa | null>(null);
  return useMemo((): FonteAcesso => {
    const daqui14 = new Date(Date.now() + 14 * 864e5).toISOString();
    const link = (primeira: boolean): LinkDado => ({ url: `${origem}/acesso-tecnico/EXEMPLO-${primeira ? "PRIMEIRA" : "FORA"}`, primeira });
    const linha = (p: Partial<AcessoTecnico>): AcessoTecnico => ({
      pessoaId: "exemplo", nome, email: "", tipo: "tecnico_fora", estado: "pendente", criadoEm: new Date().toISOString(),
      expiraEm: daqui14, aceiteEm: null, ultimoAcesso: null, contaPropria: null, ...p,
    });
    return {
      aLer: false, erro: null, acesso: lerAcesso(a, conta), funcoes: FUNCOES_DE_EXEMPLO, podeDarConta: true,
      empresa: "Mudelar", exemplo: true,
      darAcesso: async ({ email, funcaoId }) => {
        if (!funcaoId) { setA(linha({ email })); setConta(null); return { ok: true, link: link(false) }; }
        const f = FUNCOES_DE_EXEMPLO.find((x) => x.id === funcaoId);
        setA(linha({ email, tipo: "primeira_entrada" }));
        setConta({ utilizadorId: "exemplo", email, ativa: true, funcaoId, funcaoNome: f?.nome ?? null, ultimoAcesso: null, podeMudarFuncao: true, podeDesativar: true });
        return { ok: true, link: link(true) };
      },
      novoLink: async () => { if (a) setA({ ...a, estado: "pendente", expiraEm: daqui14 }); return { ok: true, link: link(a?.tipo !== "tecnico_fora") }; },
      mudarFuncao: async (funcaoId) => {
        const f = FUNCOES_DE_EXEMPLO.find((x) => x.id === funcaoId);
        if (conta) setConta({ ...conta, funcaoId, funcaoNome: f?.nome ?? null });
        return { ok: true };
      },
      desativar: async () => {
        if (a?.tipo === "tecnico_fora") setA({ ...a, estado: "tirado" });
        else if (conta) setConta({ ...conta, ativa: false });
        return { ok: true };
      },
      reativar: async () => { if (conta) setConta({ ...conta, ativa: true }); return { ok: true }; },
      recarregar: () => {},
    };
  }, [a, conta, nome, origem]);
}
