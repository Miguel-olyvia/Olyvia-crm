// Edge Function bmg-apollo (Deno), 29/12/2026: os contactos do Apollo para as cold calls da BMG Services. A chave é o segredo APOLLO_API_KEY
// das funções: nunca vai ao ecrã nem aos registos. Ações (POST { acao, organizacao_id, … }), todas com a sessão de quem pede:
//   · ligado: há chave?
//   · procurar { cargos, locais, setores, tamanhos, palavra, pagina }: não gasta créditos.
//   · juntar { pessoas }: põe na lista as que se escolheram. Não gasta créditos.
//   · revelar { frio_id, telemovel }: 1 crédito, ou até 9 com o telemóvel. A base reserva antes, com o limite do mês.
//   · telemovel { frio_id }: o telemóvel que se pediu já chegou? Não gasta mais nada.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.80.0";
import { enderecoContacto, enderecoProcura, enderecoTelemovel, fraseDoErro, ID_APOLLO, lerContacto, lerFiltros, lerProcura, lerTelemovel } from "../_shared/apollo.ts";
import { getCorsHeaders } from "../_shared/cors.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TALVEZ = "O crédito pode já ter sido gasto: espera dois minutos antes de pedir outra vez.";
const ACOES = ["ligado", "procurar", "juntar", "revelar", "telemovel"];
class Recusa extends Error { constructor(texto: string, readonly status = 409, readonly codigo?: string) { super(texto); } }
/** As frases da base (BMS…) são para a pessoa; o resto fica nos registos. */
const daBase = (e: { message?: string; code?: string }): Error => {
  const m = /^BMS\d+: (.+)$/s.exec(e.message ?? "");
  if (m) return new Recusa(m[1], e.code === "42501" ? 403 : 409);
  if (e.code === "42883" || e.code === "PGRST202" || e.code === "42P01" || e.code === "PGRST205") return new Recusa("Falta correr o SQL das cold calls nesta base.", 409, "sem_sql");
  return new Error(`base ${e.code ?? "?"}: ${e.message ?? ""}`);
};

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = getCorsHeaders(req);
  const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), chave = Deno.env.get("APOLLO_API_KEY")?.trim();
  if (!url || !anon || !servico) return resp(500, { erro: "Serviço indisponível. Tenta mais tarde." });
  const token = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return resp(401, { erro: "Sessão em falta. Volta a entrar." });
  const semSessao = { auth: { persistSession: false, autoRefreshToken: false } };
  const eu = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, ...semSessao });
  const { data: sessao, error: eSessao } = await eu.auth.getUser(token);
  if (eSessao || !sessao?.user) return resp(401, { erro: "Sessão inválida ou expirada. Volta a entrar." });

  let corpo: Record<string, unknown> | null = null;
  try { corpo = await req.json(); } catch { corpo = null; }
  const acao = typeof corpo?.acao === "string" ? corpo.acao : "", org = corpo?.organizacao_id, frio = corpo?.frio_id;
  if (!ACOES.includes(acao)) return resp(400, { erro: "Ação desconhecida." });
  if (typeof org !== "string" || !UUID_RE.test(org)) return resp(400, { erro: "Pedido inválido." });
  if ((acao === "revelar" || acao === "telemovel") && (typeof frio !== "string" || !UUID_RE.test(frio))) return resp(400, { erro: "Pedido inválido." });

  const sb = createClient(url, servico, semSessao);
  const base = async <T>(nome: string, args: Record<string, unknown>): Promise<T> => { const { data, error } = await sb.rpc(nome, args); if (error) throw daBase(error); return data as T; };
  const apollo = async (metodo: "GET" | "POST", endereco: string): Promise<{ status: number; json: unknown }> => {
    const r = await fetch(endereco, { method: metodo, headers: { "x-api-key": chave!, accept: "application/json", "content-type": "application/json", "cache-control": "no-cache" }, signal: AbortSignal.timeout(25_000) });
    const t = await r.text();
    try { return { status: r.status, json: JSON.parse(t) }; } catch { return { status: r.ok ? 502 : r.status, json: null }; }
  };

  try {
    // a permissão vem da base, com a sessão da pessoa
    const { data: pode, error: ePode } = await eu.rpc("bmg_beta_frios_pode", { p_org: org });
    if (ePode) throw daBase(ePode);
    if (pode !== true) throw new Recusa("As cold calls são da BMG Services.", 403);
    if (acao === "ligado") return resp(200, { ligado: !!chave });

    if (acao === "juntar") {
      const todas = Array.isArray(corpo?.pessoas) ? corpo.pessoas : [];
      if (todas.length > 100) throw new Recusa("Junta até 100 pessoas de cada vez.", 400);
      const pessoas = todas.flatMap((x: Record<string, unknown>) =>
        typeof x?.id === "string" && ID_APOLLO.test(x.id) && typeof x.nome === "string" && x.nome.trim()
          ? [{ id: x.id, nome: x.nome, cargo: typeof x.cargo === "string" ? x.cargo : null, empresa: typeof x.empresa === "string" ? x.empresa : null, tem_email: x.tem_email === true, tem_telemovel: x.tem_telemovel === true }] : []);
      if (!pessoas.length) throw new Recusa("Escolhe pelo menos uma pessoa.", 400);
      return resp(200, { juntas: await base<number>("bmg_beta_frios_juntar", { p_org: org, p_auth: sessao.user.id, p_pessoas: pessoas }) });
    }
    if (!chave) throw new Recusa("Falta ligar o Apollo: a chave ainda não está gravada no Supabase.", 409, "por_ligar");

    if (acao === "procurar") {
      const f = lerFiltros(corpo);
      if (!f.cargos.length && !f.setores.length && !f.palavra) throw new Recusa("Escolhe pelo menos um cargo, um setor ou uma palavra.", 400);
      const r = await apollo("POST", enderecoProcura(f));
      if (r.status !== 200) { console.error("bmg-apollo: procura recusada", r.status); throw new Recusa(fraseDoErro(r.status), 502); }
      const lido = lerProcura(r.json);
      if (!lido) { console.error("bmg-apollo: procura com outra forma"); throw new Recusa(fraseDoErro(500), 502); }
      const { data: tem, error } = lido.pessoas.length ? await sb.from("bmg_beta_frios").select("apollo_id, estado, deleted_at").eq("organization_id", org).in("apollo_id", lido.pessoas.map((p) => p.id)) : { data: [], error: null };
      if (error) throw daBase(error);
      const la = new Map((tem ?? []).filter((x) => !x.deleted_at || x.estado === "nao_ligar").map((x) => [x.apollo_id, x.estado]));
      return resp(200, { total: lido.total, pagina: f.pagina, pessoas: lido.pessoas.map((p) => ({ ...p, na_lista: la.get(p.id) ?? null })) });
    }

    if (acao === "revelar") {
      const telemovel = corpo?.telemovel === true;
      const { reserva, apollo_id } = await base<{ reserva: string; apollo_id: string }>("bmg_beta_apollo_reservar", { p_org: org, p_auth: sessao.user.id, p_frio: frio, p_creditos: telemovel ? 9 : 1 });
      let r: { status: number; json: unknown };
      try { r = await apollo("POST", enderecoContacto(apollo_id, telemovel)); } catch (e) {
        // sem resposta não se sabe se gastou: a reserva fica a contar
        console.error("bmg-apollo: contacto sem resposta", e instanceof Error ? e.name : "?");
        throw new Recusa(`O Apollo não respondeu a tempo. ${TALVEZ}`, 504);
      }
      if (r.status !== 200) {
        // só se devolve a reserva quando o Apollo recusou mesmo; um 5xx pode ter gasto
        const recusou = r.status >= 400 && r.status < 500;
        console.error("bmg-apollo: contacto recusado", r.status);
        if (recusou) await base("bmg_beta_apollo_devolver", { p_reserva: reserva }).catch((e) => console.error("bmg-apollo: reserva por devolver", e instanceof Error ? e.message.slice(0, 200) : "?"));
        throw new Recusa(recusou ? fraseDoErro(r.status) : `O Apollo falhou a meio. ${TALVEZ}`, 502);
      }
      const lido = lerContacto(r.json, telemovel);
      if (lido === "estranho") { console.error("bmg-apollo: contacto com outra forma"); throw new Recusa(`Não se percebeu a resposta do Apollo. ${TALVEZ}`, 502); }
      // já se pagou: uma falha da base não pode deitar fora o que veio, por isso tenta-se duas vezes
      const guardar = () => base<boolean>("bmg_beta_apollo_guardar", { p_reserva: reserva, p_dados: lido?.dados ?? {}, p_creditos: lido?.creditos ?? 0, p_pedido: lido?.pedido ?? null });
      let bloqueado = false;
      try { bloqueado = await guardar(); } catch (e1) {
        console.error("bmg-apollo: não gravou à primeira", e1 instanceof Error ? e1.message.slice(0, 200) : "?");
        await new Promise((k) => setTimeout(k, 1_500));
        try { bloqueado = await guardar(); } catch (e2) {
          // «já foi guardado»: a primeira tinha ficado gravada, só se perdeu a resposta
          if (!(e2 instanceof Recusa && /já foi guardado/.test(e2.message))) { console.error("bmg-apollo: contacto por gravar", e2 instanceof Error ? e2.message.slice(0, 200) : "?"); throw new Recusa(`O contacto veio, mas não se conseguiu gravar. ${TALVEZ}`, 500); }
        }
      }
      return resp(200, { encontrou: !!lido, a_chegar: !!lido?.pedido && !bloqueado, bloqueado, incerto: telemovel && !!lido && !lido.pedido && !lido.dados.telefone && lido.creditos === 9 });
    }

    // o telemóvel pedido antes
    const { data: f, error } = await sb.from("bmg_beta_frios").select("pedido_id, telemovel").eq("id", frio as string).eq("organization_id", org).maybeSingle();
    if (error) throw daBase(error);
    if (!f || f.telemovel !== "a_chegar" || !f.pedido_id) return resp(200, { a_chegar: false });
    const r = await apollo("GET", enderecoTelemovel(f.pedido_id)), t = lerTelemovel(r.status, r.json);
    if (t.que === "erro") { console.error("bmg-apollo: telemóvel recusado", r.status); throw new Recusa(fraseDoErro(r.status), 502); }
    if (t.que === "a_chegar") return resp(200, { a_chegar: true });
    const perdido = t.que === "perdido", telefone = t.que === "acabou" ? t.telefone : null;
    const bloqueado = await base<boolean>("bmg_beta_apollo_telemovel", { p_frio: frio, p_pedido: f.pedido_id, p_telefone: telefone, p_perdido: perdido });
    return resp(200, { a_chegar: false, chegou: !!telefone && !bloqueado, perdido, bloqueado });
  } catch (e) {
    if (e instanceof Recusa) return resp(e.status, { erro: e.message, ...(e.codigo ? { codigo: e.codigo } : {}) });
    // nunca o corpo da resposta: tem dados de pessoas
    console.error("bmg-apollo: erro", acao, e instanceof Error ? `${e.name} ${e.message}`.slice(0, 300) : "?");
    return resp(500, { erro: "Não foi possível falar com o Apollo. Tenta outra vez daqui a pouco." });
  }
});
