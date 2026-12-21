// CRM → Pessoas BMG (fase 1): as contas puras — junção por email/telefone/nome, papel, internos fora, filtros, pesquisa,
// avisos só com datas reais, ligações com as rotas certas, linha do tempo e mapa de decisão.
import { describe, expect, it } from "vitest";
import {
  contarPapeis, derivarPapel, eventosPublicacao, filtrarPessoas, juntarPessoas, mapaDecisao, nomesInternos, normalizarTelefone,
  registoDeLead, registoDePortal, registosDeEdificio, textoPortal, type PessoaBmg, type Registo, type Rotas,
} from "./pessoasBmg";
import {
  AGORA, CASTILHO, CASTILHO_ED, DETALHES, LUMEN, LUMEN_PROC, PORTAL, PUBLICACAO_LUMEN, acesso, cartao,
} from "./fixturasPessoasBmg";

const ROTAS: Rotas = { leads: true, edificios: true };
const cartoes = [LUMEN, CASTILHO, LUMEN_PROC];

function cenario(rotas: Rotas = ROTAS): PessoaBmg[] {
  const regs: Registo[] = [
    ...cartoes.map((c) => registoDeLead(c, DETALHES[c.id] ?? null, rotas, AGORA)),
    ...registosDeEdificio(CASTILHO_ED, rotas),
    ...PORTAL.utilizadores.map((u) => registoDePortal(u, PORTAL.pedidos, rotas)),
  ].filter((r): r is Registo => !!r);
  return juntarPessoas(regs, nomesInternos({ cartoes, detalhes: Object.values(DETALHES), edificios: [CASTILHO_ED], pedidos: PORTAL.pedidos }));
}
const porNome = (ps: PessoaBmg[], n: string) => ps.find((p) => p.nome === n)!;

describe("Pessoas BMG: papel", () => {
  it("deriva o papel do cargo/função", () => {
    expect(derivarPapel(null, "CEO")).toBe("decisor");
    expect(derivarPapel("ceo", "CEO")).toBe("decisor");
    expect(derivarPapel("Procurement", "CEO")).toBe("contacto");
    expect(derivarPapel("COO")).toBe("decisor");
    expect(derivarPapel("Conselho de Administração")).toBe("decisor");
    expect(derivarPapel("Administradora de condomínio")).toBe("administrador");
    expect(derivarPapel("Facility Manager")).toBe("gestor");
    expect(derivarPapel("Gestora de contrato")).toBe("gestor");
    expect(derivarPapel("Condómina, fração 4.º B")).toBe("condomino");
    expect(derivarPapel("Porteiro")).toBe("porteiro");
    expect(derivarPapel("Concierge")).toBe("porteiro");
    expect(derivarPapel("Arquiteto")).toBe("contacto");
    expect(derivarPapel(null)).toBe("contacto");
  });
});

describe("Pessoas BMG: juntar", () => {
  it("junta por email (sem maiúsculas nem espaços), por telefone (só dígitos, com ou sem +351) e, sem ambos, pelo nome no mesmo edifício", () => {
    const ps = cenario();
    expect(ps.map((p) => p.nome)).toEqual(["Ana Sobral", "Manuel Rocha", "Paulo Matias", "Teresa Almeida"]);
    const teresa = porNome(ps, "Teresa Almeida");
    // lead (email) + portal (mesmo email) + administradora do edifício (só nome, mesmo edifício da lead ganha)
    expect(teresa.chaves).toEqual(["edificio:e1:admin", "lead:lb", "portal:u1"]);
    expect(teresa.papel).toBe("administrador");
    const ana = porNome(ps, "Ana Sobral");
    expect(ana.chaves).toEqual(["lead:lc", "portal:u2"]);
    expect(ana.email).toBe("ana.sobral@lumen.pt");
    expect(normalizarTelefone("+351 934 555 010")).toBe("934555010");
    expect(normalizarTelefone("00351934555010")).toBe("934555010");
  });

  it("dois registos com emails diferentes não se juntam só pelo nome", () => {
    const base = { fonte: "portal" as const, telefone: null, entidade: "X", cargo: null, papel: "contacto" as const, ligacoes: [], eventos: [], ultimoContacto: null, avisos: [], proximo: null, portal: null, edificios: ["e9"] };
    const ps = juntarPessoas([
      { ...base, chave: "a", nome: "Rita Silva", email: "rita@a.pt" },
      { ...base, chave: "b", nome: "Rita Silva", email: "rita@b.pt" },
    ]);
    expect(ps).toHaveLength(2);
  });

  it("nunca mostra internos: responsável da lead, gestor do edifício, técnicos, quem tratou os pedidos — nem com acesso ao portal", () => {
    const ps = cenario();
    expect(ps.some((p) => p.nome === "Rui Comercial")).toBe(false);
    const internos = nomesInternos({ cartoes, detalhes: Object.values(DETALHES), edificios: [CASTILHO_ED], pedidos: PORTAL.pedidos });
    expect(internos.has("rui comercial")).toBe(true);
    expect(internos.has("tiago tecnico")).toBe(true);
  });
});

describe("Pessoas BMG: ficha", () => {
  it("ligações com o papel em cada uma e as rotas reais (lead e edifício)", () => {
    const teresa = porNome(cenario(), "Teresa Almeida");
    const lead = teresa.ligacoes.find((l) => l.tipo === "lead")!;
    const ed = teresa.ligacoes.find((l) => l.tipo === "edificio")!;
    expect(lead).toMatchObject({ id: "lb", href: "/edificios/leads/lb", papel: "administrador", estado: "Lead · Ganha" });
    expect(ed).toMatchObject({ id: "e1", href: "/edificios/e1", papel: "administrador" });
    // sem a permissão ou sem o módulo: sem ligação (nada de botões mortos)
    const sem = porNome(cenario({ leads: false, edificios: false }), "Teresa Almeida");
    expect(sem.ligacoes.every((l) => l.href === null)).toBe(true);
  });

  it("último contacto e «Sem contacto há N dias» só com datas reais (R1, R2, follow-up); próximo passo da lead em curso", () => {
    const paulo = porNome(cenario(), "Paulo Matias");
    expect(paulo.papel).toBe("decisor");
    expect(paulo.cargo).toBe("CEO");
    expect(paulo.ultimoContacto).toBe("2026-11-10");
    expect(paulo.avisos.map((a) => a.texto)).toEqual([
      "A proposta da lead «Torre Lumen» chegou ao dia 30 sem estado.",
      "Sem contacto há 41 dias (lead «Torre Lumen»).",
    ]);
    expect(paulo.proximo).toBe("Ligar antes da reunião do conselho");
    // Ana: sem nenhuma data de contacto → sem último contacto e sem aviso inventado
    const ana = porNome(cenario(), "Ana Sobral");
    expect(ana.ultimoContacto).toBeNull();
    expect(ana.avisos).toEqual([]);
  });

  it("linha do tempo: só eventos com data, mais recente primeiro, sem o nome de quem registou", () => {
    const paulo = porNome(cenario(), "Paulo Matias");
    expect(paulo.eventos.map((e) => `${e.tipo}|${e.texto}`)).toEqual([
      "Proposta|Proposta apresentada na R2",
      "Etapa|Lead «Torre Lumen» em «R1»",
      "Reunião|R1",
      "Entrada|Lead «Torre Lumen» criada (Site)",
    ]);
    const teresa = porNome(cenario(), "Teresa Almeida");
    expect(teresa.eventos.map((e) => e.tipo)).toEqual(["Avaria", "Portal", "Fecho", "Entrada"]);
    expect(teresa.avisos.map((a) => a.curto)).toEqual(["1 pedido"]);
    expect(eventosPublicacao(PUBLICACAO_LUMEN.publicacao!, "Torre Lumen").map((e) => e.texto)).toEqual([
      "Proposta da lead «Torre Lumen» publicada no portal", "Proposta vista no portal (3 vezes)",
    ]);
    const aceite = { ...PUBLICACAO_LUMEN.publicacao!, estado: "aceite" as const, decidida_em: "2026-12-18T10:00:00Z", pacote_aceite: "Better" as const, prova: "OTP_SMS_VERIFIED", decidida_por_nome: "Paulo Matias" };
    expect(eventosPublicacao(aceite, "Torre Lumen").at(-1)!.texto).toBe("Proposta Better aceite por Paulo Matias (prova por SMS)");
  });

  it("acesso ao portal: pode aprovar / convidado / sem acesso (só se o portal foi lido)", () => {
    const ps = cenario();
    expect(textoPortal(porNome(ps, "Teresa Almeida"), true)?.texto).toBe("Portal: pode aprovar");
    expect(textoPortal(porNome(ps, "Ana Sobral"), true)?.texto).toBe("Portal: convidado, por ativar");
    expect(textoPortal(porNome(ps, "Manuel Rocha"), true)?.texto).toBe("Sem acesso ao portal");
    expect(textoPortal(porNome(ps, "Manuel Rocha"), false)).toBeNull();
  });
});

describe("Pessoas BMG: cartões, filtro e pesquisa", () => {
  it("conta por papel e quantos têm algo a tratar; filtra pelo cartão", () => {
    const ps = cenario();
    const c = contarPapeis(ps);
    expect(c.map((x) => [x.nome, x.total, x.aTratar])).toEqual([
      ["Decisores", 1, 1], ["Administradores", 1, 1], ["Gestores de contrato", 0, 0], ["Condóminos", 0, 0], ["Porteiros e concierge", 0, 0],
      ["Outros contactos", 2, 0],
    ]);
    expect(filtrarPessoas(ps, "decisor", "").map((p) => p.nome)).toEqual(["Paulo Matias"]);
    expect(filtrarPessoas(ps, "contacto", "").map((p) => p.nome)).toEqual(["Ana Sobral", "Manuel Rocha"]);
    expect(contarPapeis(ps.filter((p) => p.papel !== "contacto")).some((x) => x.k === "contacto")).toBe(false);
  });

  it("pesquisa por nome (sem acentos), edifício, telefone (só os dígitos) e email", () => {
    const ps = cenario();
    expect(filtrarPessoas(ps, null, "teresa").map((p) => p.nome)).toEqual(["Teresa Almeida"]);
    expect(filtrarPessoas(ps, null, "castilho").map((p) => p.nome)).toEqual(["Manuel Rocha", "Teresa Almeida"]);
    expect(filtrarPessoas(ps, null, "934 555").map((p) => p.nome)).toEqual(["Ana Sobral"]);
    expect(filtrarPessoas(ps, null, "210000111").map((p) => p.nome)).toEqual(["Manuel Rocha"]);
    expect(filtrarPessoas(ps, null, "lumen.pt").map((p) => p.nome)).toEqual(["Ana Sobral", "Paulo Matias"]);
    expect(filtrarPessoas(ps, null, "ninguém")).toEqual([]);
  });
});

describe("Pessoas BMG: mapa de decisão", () => {
  it("decide quem é decisor; os outros da mesma empresa ficam como contactos", () => {
    const m = mapaDecisao(LUMEN, cenario(), ROTAS);
    expect(m.href).toBe("/edificios/leads/la");
    expect(m.decide.map((x) => [x.nome, x.texto, x.nota])).toEqual([["Paulo Matias", "Decisor · CEO", "Sem contacto há 41 dias."]]);
    expect(m.decisorPorIdentificar).toBeNull();
    expect(m.contactos.map((x) => [x.nome, x.texto])).toEqual([["Ana Sobral", "Contacto · Procurement"]]);
  });

  it("com o cargo do decisor mas sem pessoa nesse cargo: «por identificar»; só uma pessoa: só o que existe", () => {
    const l = cartao({ id: "lx", nome: "Hotel Sol", contacto_nome: "Rui Sousa", decisor_cargo: "Board" });
    const r = registoDeLead(l, null, ROTAS, AGORA)!;
    // sem a ficha a pessoa é o decisor (a lead só diz o cargo); com a função diferente, o decisor fica por identificar
    expect(mapaDecisao(l, juntarPessoas([r]), ROTAS).decide.map((x) => x.nome)).toEqual(["Rui Sousa"]);
    const r2 = registoDePortal(acesso({ id: "u9", nome: "Rui Sousa", entidade: "Hotel Sol", cargo: "Arquiteto" }), [], ROTAS)!;
    const m = mapaDecisao(cartao({ ...l, contacto_nome: "Outro" }), juntarPessoas([r2]), ROTAS);
    expect(m.decide).toEqual([]);
    expect(m.decisorPorIdentificar).toBe("Board");
    expect(m.contactos.map((x) => x.nome)).toEqual(["Rui Sousa"]);
  });
});
