// rh-assistente-ai — o «motor» do Assistente do RH (módulo /rh-exemplo): uma diretora de RH sénior que lê, cruza com o
// Código do Trabalho e diz o que fazer, como e onde na app. NUNCA executa nada.
//
// Stateless, como o controlo-gestao-ai: o browser manda a conversa e as declarações das ferramentas; aqui chama-se o Gemini
// com function calling e devolve-se texto ou pedidos de ferramentas. As ferramentas correm no browser, com a sessão do
// utilizador (RLS). Este ficheiro não lê nem grava dados de negócio: só confirma o acesso (uma de PERMISSOES_GESTAO_RH, com o JWT de
// quem chama), limita pedidos e cobra créditos (helpers partilhados, service_role).
//
// ── CONTRATO HTTP (idêntico ao de controlo-gestao-ai, para o browser reutilizar o mesmo motor) ─────────────────────────
// POST /functions/v1/rh-assistente-ai   Authorization: Bearer <JWT do utilizador>  (service_role é recusada)
// Pedido (JSON, até 1,5 MB):
//   org       uuid                                  a organização ativa
//   tier?     "quick" | "default" | "analise"       quick → modelo rápido; analise → mesmo modelo, 16384 tokens e 120 s
//   sistema?  string (≤ 24000)                      instruções do ecrã, SUBORDINADAS ao prompt do servidor (prompt.ts)
//   messages  1..60 de:
//               { role:"user", content }                         (≤ 4000)
//               { role:"assistant", content?, calls?:[{id,name,args?}] }
//               { role:"tool", id, name, result? }               (id = o id devolvido pelo servidor, com o selo)
//   tools     0..28 de { name, description, parameters (JSON Schema) }
//   flags?    { pode_custos?, pode_ausencias?, pode_assiduidade?, pode_contratos?, pode_processamento?, pode_admissoes?,
//               pode_denuncias? }  — SÓ BOOLEANOS, opcional, EXTRA DO RH. O que o ecrã sabe das permissões de quem pergunta;
//               só ajusta o tom e os ecrãs sugeridos. A segurança real é a RLS das ferramentas no browser. Não entra no selo.
// Resposta 200:
//   { tipo:"texto", text, truncated? }  |  { tipo:"ferramentas", calls:[{ id, name, args }], text? }
//   (o id de cada chamada é opaco: «rh_<16 hex>.<volta>.<ms>.<mac>[~assinatura]»; devolve-se tal e qual no resultado)
// Erros: { erro, codigo } com codigo/estado:
//   sem_sessao 401 · sem_permissao 403 · sem_creditos 402 · limite 429 (+Retry-After) · pedido_invalido 400 ·
//   modelo_indisponivel 503 · ocupado 503
// Créditos: CUSTO_CREDITOS por pergunta; continuações seladas (selo.ts) não cobram — UMA vez: cada volta selada só é gratuita
// na primeira vez que chega (registo em rate_limit_attempts, bucket CONTINUACAO.bucket). Reenviar o mesmo pedido selado
// (ou a mesma volta com outro subconjunto das chamadas) cobra como pergunta nova. Um novo envio depois de uma falha do
// modelo também cobra (a marca não se desfaz).
// Acesso: basta UMA das permissões de gestão do RH (PERMISSOES_GESTAO_RH, as do menu RH).
// Ligações no texto: markdown «[rótulo](/rh-exemplo/...)», só caminhos internos da tabela do prompt (o ecrã deve aceitar só
// caminhos que comecem por «/rh-exemplo/» e mostrar o resto como texto).
//
// Sem logs de conteúdo: só métricas (utilizador, org, nº de mensagens, tokens, duração).
import { AuthError, resolveCallerIdentity } from "../_shared/auth.ts";
import { corpoGemini, limparTexto, type RespostaAnalista, respostaDoGemini, type Uso, validarPedido, LIMITES } from "./conversao.ts";
import { instrucaoSistema } from "./prompt.ts";
import { type ContextoSelo, lerSelo, MAX_VOLTAS_GRATIS, resumoPergunta, selar } from "./selo.ts";

export const CUSTO_CREDITOS = 2;
// cada volta de ferramentas é um pedido: um resumo de abertura pode fazer várias seguidas
export const LIMITE_MINUTO = { bucket: "rh-assistente-ai", maxAttempts: 40, windowMinutes: 1 };
export const LIMITE_DIA = { bucket: "rh-assistente-ai-dia", maxAttempts: 800, windowMinutes: 1440 };
/**
 * O acesso ao Assistente: pelo menos UMA das permissões de gestão do RH. Cópia de PERMISSOES_RH em
 * src/components/sidebar/menuConfig.ts (15/12/2026, as permissões das entradas do menu RH e das rotas /rh-exemplo/*,
 * incluindo as de admissão). Se essa lista mudar, mudar aqui também (o frontend usa a mesma).
 * Não se usa hr.module.access: está em PERMISSOES_ESCONDIDAS (permissoesEmUso.ts) e nenhum perfil novo a pode receber.
 */
export const PERMISSOES_GESTAO_RH = [
  // pessoas
  "hr.pessoas.view",
  // organizacao
  "hr.pessoas.colocacao.view",
  // assiduidadeEAusencias
  "hr.ausencias.view", "hr.ausencias.aprovar.chefia", "hr.ausencias.aprovar.rh", "hr.assiduidade.view", "hr.assiduidade.equipa.view",
  // centros
  "hr.locais.view",
  // modelos
  "hr.pessoas.documentos.modelos.view",
  // processamento
  "hr.processamento.periodo.view", "hr.vencimento.codigos.view", "hr.vencimento.subsidio.view",
  // custos
  "hr.pessoas.retribuicao.view",
  // denuncias
  "hr.denuncias.gerir",
  // admissao
  "hr.pessoas.convite.enviar", "hr.onboarding.approve",
] as const;
/** registo das continuações gratuitas já usadas (rate_limit_attempts); a janela cobre a validade do selo (15 min) com folga */
export const CONTINUACAO = { bucket: "rh-assistente-ai-continuacao", windowMinutes: 20 };
const TEMPO_MAXIMO_MS = 60_000;
// análise (o mesmo modelo): respostas longas levam mais tempo a escrever
const TEMPO_MAXIMO_ANALISE_MS = 120_000;
// entre a 1.ª e a 2.ª tentativa de confirmar o acesso, quando a base está ocupada
const ESPERA_ACESSO_MS = 700;

export type CodigoErro = "sem_sessao" | "sem_permissao" | "sem_creditos" | "limite" | "modelo_indisponivel" | "pedido_invalido" | "ocupado";

export interface Modelos {
  principal: string;
  reserva: string;
  rapido: string;
}

export interface RespostaModelo {
  status: number;
  // deno-lint-ignore no-explicit-any
  json?: any;
}

// deno-lint-ignore no-explicit-any
type Cliente = any;

export interface Dependencias {
  /** Cliente service_role: identidade (auth.getUser + anew_users). */
  admin: Cliente;
  /** Cliente com o JWT do utilizador (nunca service_role) — para a has_anew_permission_in_org. */
  clienteUtilizador: (authHeader: string) => Cliente;
  /** Limites por utilizador (true = pode avançar; regista a tentativa). */
  limitar: (utilizador: string) => Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  /** Cobra créditos à organização; `blocked` = sem saldo. */
  cobrar: (org: string, quantidade: number) => Promise<{ blocked: boolean }>;
  reembolsar: (org: string, quantidade: number) => Promise<void>;
  /** generateContent nativo. Lança em erro de rede / tempo esgotado. */
  chamarModelo: (modelo: string, corpo: Record<string, unknown>, sinal: AbortSignal) => Promise<RespostaModelo>;
  modelos: Modelos;
  cors: Record<string, string>;
  registar?: (metricas: Record<string, unknown>) => void;
  /** chave do selo HMAC das chamadas de ferramenta (selo.ts); nunca sai do servidor */
  segredoSelo: string;
  /**
   * Marca as continuações gratuitas (chaves «<utilizador>:<raiz do id selado>:<volta>»). true = todas eram novas (passa
   * gratuita); false = alguma já tinha sido usada (cobra). Regista antes de contar, para pedidos em paralelo não passarem.
   */
  marcarContinuacao: (chaves: string[]) => Promise<boolean>;
  /** testes: espera entre as duas tentativas de confirmar o acesso */
  esperaAcessoMs?: number;
  /** testes: a data de hoje que vai no prompt (por omissão, agora) */
  agora?: () => Date;
}

const ESTADO: Record<CodigoErro, number> = {
  sem_sessao: 401,
  sem_permissao: 403,
  sem_creditos: 402,
  limite: 429,
  modelo_indisponivel: 503,
  pedido_invalido: 400,
  ocupado: 503,
};

function json(corpo: unknown, status: number, cors: Record<string, string>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });
}

function erro(codigo: CodigoErro, mensagem: string, cors: Record<string, string>, extra: Record<string, string> = {}) {
  return json({ erro: mensagem, codigo }, ESTADO[codigo], cors, extra);
}

/** Uma chamada ao modelo com reserva: erro 4xx (que não 429) no principal → tenta o de reserva, sem assinaturas reais. */
async function gerar(
  deps: Dependencias,
  modelo: string,
  pedidoCorpo: (assinaturasReais: boolean) => Record<string, unknown>,
  opcoes: { tempoMs?: number } = {},
): Promise<{ ok: true; resposta: RespostaAnalista; uso: Uso; modelo: string } | { ok: false; status?: number }> {
  const tentar = async (m: string, assinaturasReais: boolean) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), opcoes.tempoMs ?? TEMPO_MAXIMO_MS);
    try {
      return await deps.chamarModelo(m, pedidoCorpo(assinaturasReais), ctl.signal);
    } finally {
      clearTimeout(t);
    }
  };
  let usado = modelo;
  let r: RespostaModelo;
  try {
    r = await tentar(modelo, true);
    if (r.status >= 400 && r.status < 500 && r.status !== 429 && deps.modelos.reserva && deps.modelos.reserva !== modelo) {
      usado = deps.modelos.reserva;
      // a assinatura é do modelo que a deu: no de reserva vai a assinatura de reserva
      r = await tentar(usado, false);
    }
  } catch {
    return { ok: false };
  }
  if (r.status < 200 || r.status >= 300) return { ok: false, status: r.status };
  const lida = respostaDoGemini(r.json);
  if (!lida) return { ok: false, status: r.status };
  return { ok: true, resposta: lida.resposta, uso: lida.uso, modelo: usado };
}

export async function tratarPedido(req: Request, deps: Dependencias): Promise<Response> {
  const cors = deps.cors;
  const inicio = Date.now();
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return erro("pedido_invalido", "Método não suportado.", cors);

  // 1) sessão
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ") || authHeader.length <= 7) {
    return erro("sem_sessao", "Sessão em falta. Volte a entrar.", cors);
  }
  let utilizador: string;
  let authUid: string;
  try {
    const caller = await resolveCallerIdentity(req, deps.admin);
    if (caller.isServiceRole) return erro("sem_permissao", "Só para utilizadores com sessão.", cors);
    utilizador = caller.anewUserId;
    authUid = caller.authUid;
  } catch (e) {
    if (e instanceof AuthError) {
      return e.status === 401
        ? erro("sem_sessao", "Sessão inválida ou expirada. Volte a entrar.", cors)
        : erro("sem_permissao", "Sem perfil de utilizador.", cors);
    }
    throw e;
  }

  // 2) pedido (07/12: o tamanho conta-se em bytes enquanto se lê, sem ler primeiro o corpo todo para a memória)
  const tamanho = Number(req.headers.get("content-length") ?? "0");
  if (tamanho > LIMITES.corpoBytes) return erro("pedido_invalido", "Pedido grande demais.", cors);
  let corpo: unknown;
  try {
    const texto = await lerCorpo(req, LIMITES.corpoBytes);
    if (texto === null) return erro("pedido_invalido", "Pedido grande demais.", cors);
    corpo = JSON.parse(texto);
  } catch {
    return erro("pedido_invalido", "Corpo JSON inválido.", cors);
  }
  const v = validarPedido(corpo);
  if (!v.ok) return erro("pedido_invalido", v.erro, cors);
  const pedido = v.pedido;

  // 3) permissão: has_anew_permission_in_org(auth uid, <código>, org) com o cliente do UTILIZADOR — a mesma RPC e assinatura
  //    de hr-ler-contrato — para cada código de PERMISSOES_GESTAO_RH, em paralelo. Membro ativo NAQUELA organização com um
  //    papel que tenha a permissão (sem bypass de system/super admin, de propósito). Alguma `true` = passa; todas false/42501
  //    = recusa (403). Sem nenhuma true e com algum erro de BD (tempo esgotado, rede): tenta uma 2.ª vez e, se falhar,
  //    devolve «ocupado». Nunca se chama o modelo sem o acesso confirmado.
  const cliente = deps.clienteUtilizador(authHeader);
  const umaPermissao = async (codigo: string): Promise<"ok" | "recusado" | "falha"> => {
    try {
      const { data, error } = await cliente.rpc("has_anew_permission_in_org", {
        _auth_uid: authUid,
        _permission_code: codigo,
        _organization_id: pedido.org,
      });
      if (error) return error.code === "42501" ? "recusado" : "falha";
      return data === true ? "ok" : "recusado";
    } catch {
      return "falha";
    }
  };
  const confirmar = async (): Promise<"ok" | "recusado" | "falha"> => {
    const r = await Promise.all(PERMISSOES_GESTAO_RH.map(umaPermissao));
    if (r.includes("ok")) return "ok";
    return r.includes("falha") ? "falha" : "recusado";
  };
  let acesso = await confirmar();
  if (acesso === "falha") {
    await new Promise((r) => setTimeout(r, deps.esperaAcessoMs ?? ESPERA_ACESSO_MS));
    acesso = await confirmar();
  }
  if (acesso === "recusado") return erro("sem_permissao", "Sem acesso aos Recursos Humanos nesta empresa.", cors);
  if (acesso === "falha") return erro("ocupado", "A base de dados está ocupada e não foi possível confirmar o acesso. Tente de novo daqui a pouco.", cors);

  // 4) limites por utilizador (todos os pedidos contam: cada um é uma chamada ao modelo)
  const limite = await deps.limitar(utilizador);
  if (!limite.allowed) {
    return erro("limite", "Demasiados pedidos. Tente novamente daqui a pouco.", cors, { "Retry-After": String(limite.retryAfterSeconds) });
  }

  // 5) créditos: só no primeiro pedido de cada pergunta (última mensagem do utilizador). Uma continuação (resultados de
  //    ferramentas) só não cobra se responder a chamadas seladas por este servidor para este utilizador e empresa, há menos
  //    de 15 min e com menos de MAX_VOLTAS_GRATIS voltas (selo.ts); senão conta como pergunta nova.
  //    O selo cobre também a pergunta (última mensagem do utilizador + «sistema»): id selado antigo + pergunta nova cobra.
  const ultimaDoUtilizador = [...pedido.messages].reverse().find((m) => m.role === "user");
  const pergunta = await resumoPergunta(ultimaDoUtilizador?.role === "user" ? ultimaDoUtilizador.content : undefined, pedido.sistema);
  const ctxSelo: ContextoSelo = { segredo: deps.segredoSelo, utilizador, org: pedido.org, pergunta };
  const ultima = pedido.messages[pedido.messages.length - 1];
  let cobra = ultima.role === "user";
  let volta = 1;
  if (!cobra) {
    const ultimoAssistente = [...pedido.messages].reverse().find((m) => m.role === "assistant");
    const chamadas = ultimoAssistente && ultimoAssistente.role === "assistant" ? ultimoAssistente.calls ?? [] : [];
    const selos = await Promise.all(chamadas.map((c) => lerSelo(c.id, ctxSelo)));
    const valido = selos.length > 0 && selos.every((s) => s !== null);
    const v = valido ? Math.max(...selos.map((s) => s!.volta)) : Infinity;
    if (v >= MAX_VOLTAS_GRATIS) cobra = true;
    else {
      // cada volta selada só é gratuita uma vez: todas as chamadas da volta são marcadas (um subconjunto não escapa)
      const chaves = [...new Set(selos.map((s) => `${utilizador}:${s!.raiz}:${s!.volta}`))];
      if (await deps.marcarContinuacao(chaves)) volta = v + 1;
      else cobra = true;
    }
  }
  if (cobra) {
    const c = await deps.cobrar(pedido.org, CUSTO_CREDITOS);
    if (c.blocked) return erro("sem_creditos", "A empresa não tem créditos de IA disponíveis.", cors);
  }

  // 6) modelo
  const modelo = pedido.tier === "quick" ? deps.modelos.rapido : deps.modelos.principal;
  const sistema = instrucaoSistema(pedido.sistema ? limparTexto(pedido.sistema) : undefined, pedido.flags, (deps.agora ?? (() => new Date()))());
  let resultado: Awaited<ReturnType<typeof gerar>>;
  try {
    resultado = await gerar(deps, modelo, (reais) => corpoGemini(pedido, sistema, { assinaturasReais: reais }), pedido.tier === "analise" ? { tempoMs: TEMPO_MAXIMO_ANALISE_MS } : {});
  } catch {
    resultado = { ok: false };
  }

  const metricas = {
    fn: "rh-assistente-ai",
    utilizador,
    org: pedido.org,
    n_mensagens: pedido.messages.length,
    n_ferramentas: pedido.tools.length,
    cobrou: cobra,
    volta,
    ms: Date.now() - inicio,
  };

  if (!resultado.ok) {
    if (cobra) await deps.reembolsar(pedido.org, CUSTO_CREDITOS);
    deps.registar?.({ ...metricas, modelo, estado_modelo: resultado.status ?? "falha", resultado: "erro" });
    return erro("modelo_indisponivel", "O assistente do RH está indisponível neste momento. Tente novamente.", cors);
  }

  deps.registar?.({
    ...metricas,
    modelo: resultado.modelo,
    tokens_entrada: resultado.uso.entrada ?? null,
    tokens_saida: resultado.uso.saida ?? null,
    resultado: resultado.resposta.tipo,
  });
  const resposta = resultado.resposta;
  if (resposta.tipo === "ferramentas") {
    resposta.calls = await Promise.all(resposta.calls.map(async (c) => ({ ...c, id: await selar(c.id, volta, ctxSelo) })));
  }
  return json(resposta, 200, cors);
}

/** Lê o corpo contando bytes; null se passar de `max` (pára de ler logo). */
async function lerCorpo(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel();
      return null;
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    tudo.set(p, i);
    i += p.byteLength;
  }
  return new TextDecoder().decode(tudo);
}
