// Apollo.io (29/12/2026): o que se pede e o que se lê, sem rede, para se poder provar. Documentação lida nesse dia em docs.apollo.io:
//   · POST /mixed_people/api_search: procura; 0 créditos; não traz email nem telefone. Os filtros vão no endereço (nome[]=…).
//   · POST /people/match: um contacto; 1 crédito, mais 8 se vier o telemóvel. Com poll_only=true o telemóvel vai-se buscar depois.
//   · GET /webhook_result/{request_id_str}: o telemóvel; 404 RESULT_PENDING enquanto não chega.
export const BASE_APOLLO = "https://api.apollo.io/api/v1";
export const POR_PAGINA = 25;

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const texto = (x: unknown, max = 200): string | null => { const t = typeof x === "string" ? x.replace(/\s+/g, " ").trim() : ""; return t ? t.slice(0, max) : null; };
export const ID_APOLLO = /^[A-Za-z0-9]{8,64}$/;

export interface Filtros { cargos: string[]; locais: string[]; setores: string[]; tamanhos: string[]; palavra: string | null; pagina: number }
/** Só entra o que se reconhece: textos curtos, no máximo 20 por filtro. */
export function lerFiltros(corpo: unknown): Filtros {
  const c = obj(corpo), textos = (x: unknown) => [...new Set(lista(x).map((v) => texto(v, 100)).filter((v): v is string => !!v))].slice(0, 20);
  const pagina = typeof c.pagina === "number" && Number.isInteger(c.pagina) && c.pagina >= 1 && c.pagina <= 500 ? c.pagina : 1;
  return { cargos: textos(c.cargos), locais: textos(c.locais), setores: textos(c.setores), tamanhos: textos(c.tamanhos).filter((t) => /^\d{1,7},\d{1,7}$/.test(t)), palavra: texto(c.palavra, 100), pagina };
}
export function enderecoProcura(f: Filtros): string {
  const p = new URLSearchParams();
  f.cargos.forEach((v) => p.append("person_titles[]", v));
  // onde a pessoa trabalha: é lá que está o edifício
  f.locais.forEach((v) => p.append("person_locations[]", v));
  f.setores.forEach((v) => p.append("organization_industries[]", v));
  f.tamanhos.forEach((v) => p.append("organization_num_employees_ranges[]", v));
  if (f.palavra) p.append("q_keywords", f.palavra);
  p.append("page", String(f.pagina)); p.append("per_page", String(POR_PAGINA));
  return `${BASE_APOLLO}/mixed_people/api_search?${p}`;
}

export interface PessoaApollo { id: string; nome: string; cargo: string | null; empresa: string | null; tem_email: boolean; tem_telemovel: boolean }
/** Devolve null quando a resposta não tem a forma combinada: uma lista vazia tem de ser mesmo «não há ninguém». */
export function lerProcura(corpo: unknown): { total: number; pessoas: PessoaApollo[] } | null {
  const c = obj(corpo);
  if (!Array.isArray(c.people)) return null;
  const pessoas = c.people.map(obj).flatMap((p): PessoaApollo[] => {
    const id = typeof p.id === "string" && ID_APOLLO.test(p.id) ? p.id : null, nome = [texto(p.first_name, 100), texto(p.last_name_obfuscated, 90) ?? texto(p.last_name, 90)].filter(Boolean).join(" ");
    return id && nome ? [{ id, nome, cargo: texto(p.title), empresa: texto(obj(p.organization).name), tem_email: p.has_email === true, tem_telemovel: p.has_direct_phone === "Yes" || p.has_direct_phone === true }] : [];
  });
  // vieram pessoas e não se percebeu nenhuma: a resposta mudou de forma
  if (c.people.length && !pessoas.length) return null;
  return { total: typeof c.total_entries === "number" ? c.total_entries : pessoas.length, pessoas };
}

export function enderecoContacto(id: string, telemovel: boolean): string {
  const p = new URLSearchParams({ id, reveal_personal_emails: "false" });
  if (telemovel) { p.set("reveal_phone_number", "true"); p.set("poll_only", "true"); }
  return `${BASE_APOLLO}/people/match?${p}`;
}
/** O melhor número: primeiro os telemóveis, depois os diretos; os que o Apollo diz que não funcionam ficam de fora. */
export function melhorNumero(numeros: unknown): string | null {
  const l = lista(numeros).map(obj).filter((n) => !/invalid|no_status_bad/i.test(String(n.status_cd ?? n.status ?? "")));
  const tipo = (n: Obj) => String(n.type_cd ?? n.type ?? ""), n = l.find((x) => /mobile/i.test(tipo(x))) ?? l.find((x) => /direct/i.test(tipo(x))) ?? l[0];
  return n ? texto(n.sanitized_number, 40) ?? texto(n.raw_number, 40) : null;
}
export interface ContactoLido { dados: Record<string, string | number | null>; creditos: number; pedido: string | null }
/** null: o Apollo não encontrou a pessoa (e não cobra). «estranho»: respondeu de outra forma, não se sabe se cobrou. */
export function lerContacto(corpo: unknown, telemovel: boolean): ContactoLido | null | "estranho" {
  const c = obj(corpo), p = obj(c.person);
  if (c.person === null) return null;
  if (typeof p.id !== "string") return "estranho";
  const o = obj(p.organization), email = texto(p.email), telefone = telemovel ? melhorNumero(obj(p.contact).phone_numbers) : null, n = o.estimated_num_employees;
  const estado = obj(c.phone_enrichment).status, id = c.request_id_str;
  const pedido = telemovel && estado === "pending" && typeof id === "string" && /^-?\d{1,20}$/.test(id) ? id : null;
  return {
    dados: {
      nome: texto(p.name) ?? texto([p.first_name, p.last_name].filter((x) => typeof x === "string").join(" ")), cargo: texto(p.title), empresa: texto(o.name), empresa_site: texto(o.website_url, 300),
      // quando não há número, este campo pode vir como objeto vazio
      empresa_telefone: texto(o.phone, 40) ?? texto(obj(o.primary_phone).sanitized_number, 40) ?? texto(obj(o.primary_phone).number, 40),
      setor: texto(o.industry), trabalhadores: typeof n === "number" && n >= 0 ? Math.round(n) : null, cidade: texto(p.city),
      // enquanto o email não está desbloqueado o Apollo devolve um endereço de enfeite
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/^email_not_unlocked@/i.test(email) ? email : null, linkedin: texto(p.linkedin_url, 300)?.replace(/^http:/, "https:") ?? null,
      telefone: pedido ? null : telefone,
    },
    // pediu-se o telemóvel e o Apollo não disse claramente que não há: conta-se como gasto
    creditos: telefone || (telemovel && !pedido && (typeof estado !== "string" || estado === "pending")) ? 9 : 1, pedido,
  };
}

export const enderecoTelemovel = (pedido: string) => `${BASE_APOLLO}/webhook_result/${encodeURIComponent(pedido)}`;
/** «a_chegar»: volta-se a perguntar. «acabou»: com ou sem número. «perdido»: passou do prazo, pode ter sido cobrado. «erro»: não se sabe, não se mexe em nada. */
export function lerTelemovel(status: number, corpo: unknown): { que: "a_chegar" } | { que: "acabou"; telefone: string | null } | { que: "perdido" } | { que: "erro" } {
  const c = obj(corpo);
  if (status === 200) {
    const r = c.webhook_result;
    if (!r || typeof r !== "object") return c.webhook_status === "failed" ? { que: "acabou", telefone: null } : { que: "a_chegar" };
    const pessoas = lista(obj(r).people).map(obj);
    return { que: "acabou", telefone: melhorNumero(pessoas.flatMap((p) => lista(p.phone_numbers))) };
  }
  const codigo = String(obj(c.error_details).code ?? "");
  if (codigo.endsWith("RESULT_PENDING")) return { que: "a_chegar" };
  // passou do prazo, ou o Apollo não conhece o pedido: não vai chegar
  if (status === 410 || codigo.endsWith("REQUEST_ID_UNKNOWN") || codigo.endsWith("REQUEST_ID_EXPIRED")) return { que: "perdido" };
  return { que: "erro" };
}

/** O que se diz à pessoa quando o Apollo recusa. */
export function fraseDoErro(status: number): string {
  if (status === 401) return "O Apollo não aceitou a chave. Vê se a chave gravada no Supabase está certa.";
  if (status === 403) return "A chave do Apollo não tem acesso a isto. Ao criar a chave, escolhe os três acessos pedidos ou marca-a como «master key».";
  if (status === 402) return "O Apollo diz que já não há créditos na conta.";
  if (status === 422 || status === 400) return "O Apollo não percebeu o pedido. Muda os filtros e tenta outra vez.";
  if (status === 429) return "Já se fizeram muitos pedidos ao Apollo. Espera uns minutos e tenta outra vez.";
  return "O Apollo não está a responder. Tenta outra vez daqui a pouco.";
}
