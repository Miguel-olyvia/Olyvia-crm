// 4/12/2026 (Rúben: «criar uma área na equipa onde se cria e gere acessos aos técnicos de fora; quando entram na Olyvia, só podem ver
// a tal screen e o seu calendário»). Fala com as funções da base (20270135000000_acessos_tecnicos_fora.sql): listar, dar acesso (um
// link), tirar, ver o link e aceitá-lo. Não há e-mail: o gestor manda o link ao técnico (WhatsApp, SMS) e o técnico escolhe a password.

/** O código do perfil que a base cria em cada organização: a app, com ele, só mostra o Hoje do técnico e a agenda. */
export const PAPEL_TECNICO_FORA = "tecnico_fora";

export type EstadoAcesso = "pendente" | "ativo" | "tirado" | "conta";

export interface AcessoTecnico {
  pessoaId: string;
  email: string;
  estado: EstadoAcesso;
  criadoEm: string | null;
  expiraEm: string | null;
  aceiteEm: string | null;
  ultimoAcesso: string | null;
  /** «conta»: a pessoa já tem conta com outro perfil (criada no RH): os nomes desses perfis. */
  contaPropria: string | null;
}

export interface ConviteVisto {
  estado: "pendente" | "ativo" | "tirado" | "expirado" | "invalido";
  nome?: string;
  empresa?: string;
  email?: string;
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
export interface ClienteRpc { rpc: Rpc }

/** As mensagens das funções da base, em português para quem as lê. */
const ERROS: Record<string, string> = {
  sem_permissao: "A sua conta não pode dar acessos (falta «Criar utilizadores» no seu perfil).",
  email_invalido: "O e-mail não parece certo.",
  pessoa_nao_encontrada: "Esta pessoa já não está no RH.",
  pessoa_ja_tem_conta: "Esta pessoa já tem uma conta da empresa (criada no RH). Não precisa de um acesso de técnico de fora.",
  email_de_outra_pessoa: "Esse e-mail já está no acesso de outro técnico.",
  sem_acesso: "Esta pessoa não tem acesso.",
  link_invalido: "Este link já não vale. Peça um novo a quem lho mandou.",
  link_expirado: "Este link passou do prazo (14 dias). Peça um novo a quem lho mandou.",
  email_diferente: "Entrou com um e-mail diferente do convite. Saia e entre com o e-mail do convite.",
  conta_sem_perfil: "A conta ainda não está pronta. Tente outra vez daqui a uns segundos.",
  quem_deu_ja_nao_pode: "Quem lhe deu o acesso já não pode dar acessos. Peça um link novo.",
  sem_sessao: "Entre primeiro com o seu e-mail e a sua password.",
  pessoa_ja_tem_conta_activa: "Esta pessoa já tem outra conta ligada. Fale com quem lhe mandou o link.",
  conta_ja_ligada_a_outra_pessoa: "A sua conta já está ligada a outra pessoa. Fale com quem lhe mandou o link.",
};

export function mensagemDoErro(e: { message?: string } | null | undefined): string {
  const m = e?.message ?? "";
  const k = Object.keys(ERROS).find((c) => m.includes(c));
  if (k) return ERROS[k];
  if (/could not find the function|does not exist|PGRST202/i.test(m)) return "Falta aplicar na base a migração 20270135000000 (acessos dos técnicos de fora).";
  return m || "Não foi possível. Tente outra vez.";
}

type Linha = { pessoa_id: string; email: string | null; estado: string; criado_em: string | null; expira_em: string | null; aceite_em: string | null; ultimo_acesso: string | null; conta_propria: string | null };

export async function listarAcessos(sb: ClienteRpc, org: string): Promise<{ L: AcessoTecnico[]; erro: string | null }> {
  const { data, error } = await sb.rpc("neg_acessos_tecnicos_listar", { p_org: org });
  if (error) return { L: [], erro: mensagemDoErro(error) };
  const L = ((data as Linha[] | null) ?? []).map((r): AcessoTecnico => ({
    pessoaId: r.pessoa_id, email: r.email ?? "", estado: (["pendente", "ativo", "tirado"].includes(r.estado) ? r.estado : "conta") as EstadoAcesso,
    criadoEm: r.criado_em, expiraEm: r.expira_em, aceiteEm: r.aceite_em, ultimoAcesso: r.ultimo_acesso, contaPropria: r.conta_propria,
  }));
  return { L, erro: null };
}

export async function darAcesso(sb: ClienteRpc, org: string, pessoaId: string, email: string): Promise<{ codigo: string | null; erro: string | null }> {
  const { data, error } = await sb.rpc("neg_acesso_tecnico_criar", { p_org: org, p_pessoa: pessoaId, p_email: email.trim().toLowerCase() });
  if (error || typeof data !== "string" || !data) return { codigo: null, erro: mensagemDoErro(error) };
  return { codigo: data, erro: null };
}

export async function tirarAcesso(sb: ClienteRpc, org: string, pessoaId: string): Promise<string | null> {
  const { error } = await sb.rpc("neg_acesso_tecnico_tirar", { p_org: org, p_pessoa: pessoaId });
  return error ? mensagemDoErro(error) : null;
}

export async function verConvite(sb: ClienteRpc, codigo: string): Promise<{ c: ConviteVisto | null; erro: string | null }> {
  const { data, error } = await sb.rpc("neg_acesso_tecnico_ver", { p_codigo: codigo });
  if (error) return { c: null, erro: mensagemDoErro(error) };
  return { c: (data as ConviteVisto | null) ?? { estado: "invalido" }, erro: null };
}

export async function aceitarConvite(sb: ClienteRpc, codigo: string): Promise<{ org: string | null; erro: string | null }> {
  const { data, error } = await sb.rpc("neg_acesso_tecnico_aceitar", { p_codigo: codigo });
  if (error) return { org: null, erro: mensagemDoErro(error) };
  return { org: (data as { organization_id?: string } | null)?.organization_id ?? null, erro: null };
}

/** O endereço que o técnico abre. O testarh está atrás da proteção do Vercel: quem é de fora entra pelo olyvia-obra (a mesma base). */
export const ENDERECO_EQUIPAS = "https://olyvia-obra-bmgest.vercel.app";
export function origemDoLink(loc: { origin: string; hostname: string } = window.location): string {
  return /testarh.*\.vercel\.app$/.test(loc.hostname) ? ENDERECO_EQUIPAS : loc.origin;
}
export const linkDoAcesso = (codigo: string, origem = origemDoLink()): string => `${origem}/acesso-tecnico/${encodeURIComponent(codigo)}`;

/** O texto para mandar ao técnico (WhatsApp, SMS): o link e o que fazer. */
export function mensagemParaTecnico(nome: string, empresa: string, link: string): string {
  const primeiro = nome.split(" ")[0] || nome;
  return `Olá ${primeiro}. ${empresa ? `A ${empresa} deu-lhe acesso` : "Tem acesso"} à Olyvia, para ver as suas tarefas nas obras e a sua agenda. `
    + `Abra este link no telemóvel e escolha a sua password: ${link}`;
}
