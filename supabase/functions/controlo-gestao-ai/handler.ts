// controlo-gestao-ai — o «motor» do Analista de Gestão (painel do CEO).
//
// Stateless: o browser manda a conversa e as declarações das ferramentas; aqui chama-se o Gemini com function calling e
// devolve-se texto ou pedidos de ferramentas. As ferramentas correm no browser, sobre os números já lidos do painel.
// Este ficheiro não lê nem grava dados de negócio: só confirma o acesso (cg_versao, com o JWT do utilizador), limita
// pedidos e cobra créditos (helpers partilhados, service_role).
//
// Sem logs de conteúdo: só métricas (utilizador, org, nº de mensagens, tokens, duração).
import { AuthError, resolveCallerIdentity } from "../_shared/auth.ts";
import { corpoGemini, limparTexto, type RespostaAnalista, respostaDoGemini, type Uso, validarPedido, LIMITES } from "./conversao.ts";
import { instrucaoSistema } from "./prompt.ts";
import { type ContextoSelo, lerSelo, MAX_VOLTAS_GRATIS, resumoPergunta, selar } from "./selo.ts";

export const CUSTO_CREDITOS = 2;
// cada volta de ferramentas é um pedido: uma análise a fundo pode fazer até 16 seguidos
export const LIMITE_MINUTO = { bucket: "controlo-gestao-ai", maxAttempts: 40, windowMinutes: 1 };
export const LIMITE_DIA = { bucket: "controlo-gestao-ai-dia", maxAttempts: 800, windowMinutes: 1440 };
const TEMPO_MAXIMO_MS = 60_000;
// análise e apresentações (o mesmo modelo): respostas longas levam mais tempo a escrever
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
  /** Cliente com o JWT do utilizador (nunca service_role) — para a cg_versao. */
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
  /** testes: espera entre as duas tentativas de confirmar o acesso */
  esperaAcessoMs?: number;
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
  try {
    const caller = await resolveCallerIdentity(req, deps.admin);
    if (caller.isServiceRole) return erro("sem_permissao", "Só para utilizadores com sessão.", cors);
    utilizador = caller.anewUserId;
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

  // 3) permissão: cg_versao com o cliente do UTILIZADOR (exige controlo_gestao.view + pessoas.view + âmbito total + custos).
  //    Só o 42501 é recusa. Outro erro (tempo esgotado com a base ocupada, rede) tenta uma 2.ª vez e, se falhar, devolve
  //    «ocupado»: nunca se chama o modelo sem o acesso confirmado, mas o ecrã não esconde o Analista por uma falha passageira.
  const confirmar = async (): Promise<"ok" | "recusado" | "falha"> => {
    try {
      const { error } = await deps.clienteUtilizador(authHeader).rpc("cg_versao", { p_org: pedido.org });
      if (!error) return "ok";
      return error.code === "42501" ? "recusado" : "falha";
    } catch {
      return "falha";
    }
  };
  let acesso = await confirmar();
  if (acesso === "falha") {
    await new Promise((r) => setTimeout(r, deps.esperaAcessoMs ?? ESPERA_ACESSO_MS));
    acesso = await confirmar();
  }
  if (acesso === "recusado") return erro("sem_permissao", "Sem acesso ao Controlo de Gestão nesta empresa.", cors);
  if (acesso === "falha") return erro("ocupado", "A base de dados está ocupada e não foi possível confirmar o acesso. Tente de novo daqui a pouco.", cors);

  // 4) limites por utilizador (todos os pedidos contam: cada um é uma chamada ao modelo)
  const limite = await deps.limitar(utilizador);
  if (!limite.allowed) {
    return erro("limite", "Demasiados pedidos. Tente novamente daqui a pouco.", cors, { "Retry-After": String(limite.retryAfterSeconds) });
  }

  // 5) créditos: só no primeiro pedido de cada pergunta (última mensagem do utilizador). Uma continuação (resultados de
  //    ferramentas) só não cobra se responder a chamadas seladas por este servidor para este utilizador e empresa, há menos
  //    de 15 min e com menos de MAX_VOLTAS_GRATIS voltas (selo.ts); senão conta como pergunta nova.
  //    09/12: o selo cobre também a pergunta (última mensagem do utilizador + «sistema»): id selado antigo + pergunta nova cobra.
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
    else volta = v + 1;
  }
  if (cobra) {
    const c = await deps.cobrar(pedido.org, CUSTO_CREDITOS);
    if (c.blocked) return erro("sem_creditos", "A empresa não tem créditos de IA disponíveis.", cors);
  }

  // 6) modelo
  const modelo = pedido.tier === "quick" ? deps.modelos.rapido : deps.modelos.principal;
  const sistema = instrucaoSistema(pedido.sistema ? limparTexto(pedido.sistema) : undefined);
  let resultado: Awaited<ReturnType<typeof gerar>>;
  try {
    resultado = await gerar(deps, modelo, (reais) => corpoGemini(pedido, sistema, { assinaturasReais: reais }), pedido.tier === "analise" ? { tempoMs: TEMPO_MAXIMO_ANALISE_MS } : {});
  } catch {
    resultado = { ok: false };
  }

  const metricas = {
    fn: "controlo-gestao-ai",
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
    return erro("modelo_indisponivel", "O analista está indisponível neste momento. Tente novamente.", cors);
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
