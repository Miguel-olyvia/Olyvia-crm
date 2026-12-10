// 10/12/2026 (Rúben: gerir os acessos à Olyvia no detalhe de cada técnico). Wrapper: o acesso de UMA pessoa para a secção
// «Acesso à Olyvia» da janela do técnico (emylia/equipa/AcessoDoTecnico.tsx). Não tem regras próprias: lê e escreve com as mesmas
// funções da área «Acessos à Olyvia» (acessosTecnicos.ts: listar, dar acesso, primeira entrada, tirar) e com as contas da empresa
// (useContasDaEquipa: criar com função, mudar a função, desativar, reativar). O estado sai de estadoAcessoTecnico.lerAcesso.
// Só quem gere acessos (users.create e users.view, como a página Equipas de obra) vê a secção; as funções da base voltam a confirmar.
// No protótipo (sem empresa, em /prototipo) a secção usa o exemplo em memória.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { usePermissions } from "@/hooks/usePermissions";
import { AcessoDoTecnico } from "@/emylia/equipa/AcessoDoTecnico";
import { lerAcesso, noPrototipo, useAcessoDeExemplo, type FonteAcesso, type ResultadoLink } from "@/emylia/equipa/estadoAcessoTecnico";
import {
  darAcesso, darPrimeiraEntrada, linkDoAcesso, listarAcessos, tirarAcesso, type AcessoTecnico, type ClienteRpc,
} from "@/emylia/equipa/acessosTecnicos";
import { useContasDaEquipa } from "./useContasDaEquipa";

const sb = supabase as unknown as ClienteRpc;

export function useAcessoDoTecnico(pessoaId: string, nome: string, ligado = true): FonteAcesso | null {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const org = activeCompany?.id ?? null;
  const gere = ligado && !!org && hasPermission("users.create") && hasPermission("users.view");
  const contas = useContasDaEquipa(gere);
  const [L, setL] = useState<AcessoTecnico[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  const ler = useCallback(async () => {
    if (!gere || !org) return;
    const r = await listarAcessos(sb, org);
    if (r.erro) { setErro(r.erro); return; }
    setErro(null); setL(r.L);
  }, [gere, org]);
  useEffect(() => { void ler(); }, [ler, versao]);

  const linha = useMemo(() => L?.find((a) => a.pessoaId === pessoaId) ?? null, [L, pessoaId]);
  const conta = useMemo(() => (linha && linha.tipo !== "tecnico_fora" ? contas?.contaPorEmail(linha.email) ?? null : null), [linha, contas]);
  const acesso = useMemo(() => lerAcesso(linha, conta), [linha, conta]);

  return useMemo((): FonteAcesso | null => {
    if (!gere || !org) return null;
    const depois = async <R extends { ok: boolean }>(r: R): Promise<R> => { await ler(); return r; };
    const comLink = (codigo: string | null, erroB: string | null, primeira: boolean): ResultadoLink =>
      erroB || !codigo ? { ok: false, erro: erroB ?? "Não foi possível criar o link." } : { ok: true, link: { url: linkDoAcesso(codigo), primeira } };
    return {
      aLer: !L && !erro || (!!contas?.aLer && !!linha && linha.tipo !== "tecnico_fora"),
      erro: erro ?? (linha && linha.tipo !== "tecnico_fora" ? contas?.erro ?? null : null),
      acesso,
      funcoes: contas?.funcoes ?? [],
      podeDarConta: !!contas?.podeCriar,
      empresa: activeCompany?.name ?? "",
      darAcesso: async ({ email, funcaoId }) => {
        if (!funcaoId) { const r = await darAcesso(sb, org, pessoaId, email); return depois(comLink(r.codigo, r.erro, false)); }
        if (!contas) return { ok: false, erro: "Ainda a ler as funções. Tente outra vez." };
        const c = await contas.criarConta({ pessoaId, nome, email, funcaoId });
        if (c.ok === false) return depois(c);
        if (c.aviso) return depois({ ok: true, aviso: c.aviso });
        const l = await darPrimeiraEntrada(sb, org, pessoaId);
        if (l.erro || !l.codigo) return depois({ ok: false, erro: `A conta foi criada. O link da primeira entrada não saiu: ${l.erro ?? "tente «Link da primeira entrada»."}` });
        return depois(comLink(l.codigo, null, true));
      },
      novoLink: async () => {
        if (acesso.tipo === "fora") { const r = await darAcesso(sb, org, pessoaId, acesso.email); return depois(comLink(r.codigo, r.erro, false)); }
        const r = await darPrimeiraEntrada(sb, org, pessoaId);
        return depois(comLink(r.codigo, r.erro, true));
      },
      mudarFuncao: async (funcaoId) => (contas && acesso.contaId ? depois(await contas.mudarFuncao(acesso.contaId, funcaoId)) : { ok: false, erro: "Esta pessoa não tem conta da empresa." }),
      desativar: async () => {
        if (acesso.tipo === "fora") { const e = await tirarAcesso(sb, org, pessoaId); return depois(e ? { ok: false, erro: e } : { ok: true }); }
        return contas && acesso.contaId ? depois(await contas.desativar(acesso.contaId)) : { ok: false, erro: "Conta não encontrada." };
      },
      reativar: async () => (contas && acesso.contaId ? depois(await contas.reativar(acesso.contaId)) : { ok: false, erro: "Conta não encontrada." }),
      recarregar: () => setVersao((n) => n + 1),
    };
  }, [gere, org, L, erro, contas, linha, acesso, pessoaId, nome, activeCompany?.name, ler]);
}

/** A secção ligada: a base quando há empresa; o exemplo em memória no protótipo; nada para quem não gere acessos. */
export default function AcessoDoTecnicoLigado({ pessoaId, nome, emailFicha, emailPorGravar, irParaEmail }: {
  pessoaId: string; nome: string;
  /** O e-mail gravado na ficha do RH: é com ele que se dá o acesso. */
  emailFicha: string;
  /** Há um e-mail escrito na ficha que ainda não se gravou. */
  emailPorGravar?: boolean;
  /** Leva ao campo do e-mail na ficha. */
  irParaEmail?: () => void;
}) {
  const { activeCompany } = useCompany();
  const exemplo = !activeCompany?.id && noPrototipo();
  const real = useAcessoDoTecnico(pessoaId, nome, !exemplo);
  const ex = useAcessoDeExemplo(nome);
  const fonte = exemplo ? ex : real;
  return fonte ? <AcessoDoTecnico fonte={fonte} nome={nome} emailFicha={emailFicha} emailPorGravar={emailPorGravar} irParaEmail={irParaEmail} /> : null;
}
