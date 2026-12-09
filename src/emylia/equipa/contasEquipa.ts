// 9/12/2026 (Rúben: «falta poder gerir os acessos e criar acessos»). O que a área «Acessos à Olyvia» precisa, além dos links (acessosTecnicos.ts),
// para gerir as CONTAS DA EMPRESA das pessoas das equipas: dar uma conta com uma função (não só o acesso de técnico de fora), mudar a função,
// desativar e reativar. Aqui só o contrato e as regras puras; quem fala com a base é o wrapper
// components/utilizadores-perfis/hooks/useContasDaEquipa.ts (as mesmas escritas do separador Utilizadores: create-user, rpc_update_user,
// delete-user/restore-user, rpc_hr_ligar_conta). A palavra-passe da conta nova é aleatória e ninguém a vê: a pessoa escolhe a sua pelo link
// da primeira entrada, que sai logo a seguir.

export interface FuncaoConta { id: string; nome: string; codigo: string }

/** A conta da empresa de uma pessoa (o utilizador e o seu vínculo à organização ativa). */
export interface ContaDaEquipa {
  utilizadorId: string;
  email: string;
  ativa: boolean;
  /** A função (role) na organização ativa; null sem vínculo ativo aqui. */
  funcaoId: string | null;
  funcaoNome: string | null;
  ultimoAcesso: string | null;
  podeMudarFuncao: boolean;
  podeDesativar: boolean;
}

export type Resultado = { ok: true } | { ok: false; erro: string };

export interface GestaoContas {
  /** Ainda a ler as contas ou as funções. */
  aLer: boolean;
  erro: string | null;
  /** As funções que se podem dar daqui (sem super administração, clientes nem o técnico de fora, que tem o seu próprio link). */
  funcoes: readonly FuncaoConta[];
  /** Quem vê pode criar contas da empresa. */
  podeCriar: boolean;
  /** A conta pelo e-mail de entrada (o que a lista dos acessos traz). */
  contaPorEmail: (email: string) => ContaDaEquipa | null;
  /** O e-mail da ficha do RH (o do trabalho; senão o pessoal), para propor ao dar acesso. */
  emailDaFicha: (pessoaId: string) => string;
  /** Cria a conta com a função e liga-a à ficha do RH. O link da primeira entrada pede-se a seguir (acessosTecnicos.darPrimeiraEntrada). */
  criarConta: (p: { pessoaId: string; nome: string; email: string; funcaoId: string }) => Promise<Resultado & { aviso?: string }>;
  mudarFuncao: (utilizadorId: string, funcaoId: string) => Promise<Resultado>;
  desativar: (utilizadorId: string) => Promise<Resultado>;
  reativar: (utilizadorId: string) => Promise<Resultado>;
}

/** Os códigos que esta área nunca dá: administração da plataforma, clientes do portal e o técnico de fora (esse vai pelo seu link). */
const FORA = new Set(["super_admin", "system_admin", "client", "tecnico_fora"]);
export function funcoesQueSeDao<R extends { id: string; nome: string; codigo: string }>(roles: readonly R[]): FuncaoConta[] {
  const vistos = new Set<string>();
  return roles
    .filter((r) => !FORA.has(r.codigo) && !vistos.has(r.id) && (vistos.add(r.id), true))
    .map((r) => ({ id: r.id, nome: r.nome, codigo: r.codigo }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/** A função que se propõe a quem não tem conta: a do técnico de obra, se houver. */
export function funcaoProposta(funcoes: readonly FuncaoConta[]): string {
  const t = funcoes.find((f) => /t[eé]cnic[oa] de obra/i.test(f.nome)) ?? funcoes.find((f) => /tecnic/i.test(f.codigo));
  return t?.id ?? "";
}

/** Uma palavra-passe que ninguém vê: só existe para a conta nascer. A pessoa escolhe a sua pelo link da primeira entrada. */
export function palavraPasseDescartavel(): string {
  // uma de cada classe (maiúscula, minúscula, algarismo, símbolo), para passar qualquer regra de força do Auth, e o resto ao acaso
  const C = ["ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!#%+-_=?"];
  const A = C.join("");
  const b = new Uint32Array(64);
  crypto.getRandomValues(b);
  const L = [...C.map((c, i) => c[b[i] % c.length]), ...Array.from(b.slice(4, 32), (x) => A[x % A.length])];
  // baralhar (Fisher-Yates) com a segunda metade dos números
  for (let i = L.length - 1; i > 0; i -= 1) { const j = b[32 + i] % (i + 1); [L[i], L[j]] = [L[j], L[i]]; }
  return L.join("");
}

export const mesmoEmail = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
