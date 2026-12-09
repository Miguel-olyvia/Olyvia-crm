// 9/12/2026 (Rúben: «falta poder gerir os acessos e criar acessos»). Wrapper: as contas da empresa para a área «Acessos à Olyvia»
// (Equipas de obra #acessos e o separador Acessos de Utilizadores e perfis). Usa as leituras e as escritas do separador Utilizadores, tal e
// qual: a lista (useUtilizadoresReais, a mesma cache), as funções (useRolesReais), as autorizações (useAutorizacoesUtilizadores) e as ações
// (useAcoesUtilizador: create-user, rpc_update_user, delete-user/restore-user). A ligação à ficha do RH é a do formulário (rpc_hr_ligar_conta).
// O contrato e as regras puras estão em emylia/equipa/contasEquipa.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import {
  funcoesQueSeDao, mesmoEmail, palavraPasseDescartavel, type ContaDaEquipa, type GestaoContas,
} from "@/emylia/equipa/contasEquipa";
import type { Utilizador } from "../tipos";
import { db } from "./clienteBase";
import { ligarPessoaRhNaBase } from "./pessoaRhNaBase";
import { useAcoesUtilizador } from "./useAcoesUtilizador";
import { useAutorizacoesUtilizadores } from "./useAutorizacoesUtilizadores";
import { useRolesReais } from "./useRolesReais";
import { useUtilizadoresReais } from "./useUtilizadoresReais";

type FichaEmail = { id: string; email_trabalho: string | null; email_pessoal: string | null };

export function useContasDaEquipa(ligado = true): GestaoContas | null {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  const dados = useUtilizadoresReais();
  const roles = useRolesReais(false, ligado);
  const aut = useAutorizacoesUtilizadores(dados.todos);
  const acoes = useAcoesUtilizador();
  const [emails, setEmails] = useState<Record<string, string>>({});

  // Os e-mails das fichas, para propor ao dar acesso. Sem permissão para ler o RH, fica vazio (escreve-se à mão).
  useEffect(() => {
    if (!org || !ligado) return;
    let vivo = true;
    void Promise.resolve(db.from("pessoas").select("id, email_trabalho, email_pessoal").eq("organization_id", org).is("deleted_at", null).limit(1000))
      .then((r: { data: FichaEmail[] | null; error: unknown }) => {
        if (!vivo || r.error || !r.data) return;
        setEmails(Object.fromEntries(r.data.map((p) => [p.id, (p.email_trabalho || p.email_pessoal || "").trim()])));
      })
      .catch(() => { /* sem leitura do RH: o e-mail escreve-se à mão */ });
    return () => { vivo = false; };
  }, [org, ligado]);

  const funcoes = useMemo(() => funcoesQueSeDao(roles.roles), [roles.roles]);
  const nomeDaFuncao = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of [...dados.rolesDosVinculos, ...roles.roles]) m.set(r.id, r.nome);
    return m;
  }, [dados.rolesDosVinculos, roles.roles]);

  const vinculoAqui = useCallback((u: Utilizador) => u.vinculos.find((v) => v.organizacaoId === org && v.ativo) ?? null, [org]);
  const porId = useCallback((id: string) => dados.todos.find((u) => u.id === id) ?? null, [dados.todos]);

  const contaPorEmail = useCallback((email: string): ContaDaEquipa | null => {
    const u = dados.todos.find((x) => mesmoEmail(x.email, email));
    if (!u) return null;
    const v = vinculoAqui(u);
    return {
      utilizadorId: u.id, email: u.email, ativa: u.ativo, funcaoId: v?.roleId ?? null,
      funcaoNome: v ? nomeDaFuncao.get(v.roleId) ?? null : null, ultimoAcesso: u.ultimoAcesso,
      // a função de um super administrador não se muda daqui (como na ficha do utilizador)
      podeMudarFuncao: !!v?.membershipId && v.roleCodigo !== "super_admin" && aut.podeEditar(u) && aut.podeGerirRoles,
      podeDesativar: aut.podeDesativar(u),
    };
  }, [dados.todos, vinculoAqui, nomeDaFuncao, aut]);

  const criarConta: GestaoContas["criarConta"] = useCallback(async ({ pessoaId, nome, email, funcaoId }) => {
    if (!org) return { ok: false, erro: "Sem empresa ativa." };
    const r = await acoes.criar(
      { nome, email: email.trim().toLowerCase(), telefone: "", posicao: "", palavraPasse: palavraPasseDescartavel() },
      [{ organizacaoId: org, roleId: funcaoId, ativo: true, ambitos: {} }],
    );
    if (!r.ok) return r;
    // a conta já existia (de outra empresa): a base só a juntou a esta, sem devolver o id; a ligação à ficha faz-se na ficha do utilizador
    if (!("id" in r) || !r.id) return { ok: true, aviso: r.aviso ?? "A conta já existia: foi juntada à empresa. Ligue-a à ficha do RH em «Perfil e permissões»." };
    const l = await ligarPessoaRhNaBase(pessoaId, r.id);
    if (l.ok === false) return { ok: false, erro: `A conta foi criada, mas não ficou ligada à ficha do RH: ${l.erro}` };
    return { ok: true };
  }, [org, acoes]);

  const mudarFuncao: GestaoContas["mudarFuncao"] = useCallback(async (id, funcaoId) => {
    const u = porId(id); const v = u ? vinculoAqui(u) : null;
    if (!u || !v?.membershipId) return { ok: false, erro: "Esta conta não tem função nesta empresa." };
    return acoes.mudarRole(u, v.membershipId, funcaoId, aut.podeGerirRoles);
  }, [porId, vinculoAqui, acoes, aut.podeGerirRoles]);

  const desativar: GestaoContas["desativar"] = useCallback(async (id) => {
    const u = porId(id);
    return u ? acoes.desativar(u) : { ok: false, erro: "Conta não encontrada." };
  }, [porId, acoes]);
  const reativar: GestaoContas["reativar"] = useCallback(async (id) => {
    const u = porId(id);
    return u ? acoes.reativar(u) : { ok: false, erro: "Conta não encontrada." };
  }, [porId, acoes]);

  const emailDaFicha = useCallback((pessoaId: string) => emails[pessoaId] ?? "", [emails]);

  return useMemo(() => (!ligado || !org ? null : {
    aLer: dados.carregando || roles.carregando,
    erro: dados.erro ?? roles.erro,
    funcoes, podeCriar: aut.podeCriar, contaPorEmail, emailDaFicha, criarConta, mudarFuncao, desativar, reativar,
  }), [ligado, org, dados.carregando, roles.carregando, dados.erro, roles.erro, funcoes, aut.podeCriar, contaPorEmail, emailDaFicha,
    criarConta, mudarFuncao, desativar, reativar]);
}
