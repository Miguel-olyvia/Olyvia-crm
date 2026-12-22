// CRM → Pessoas BMG (fase 2): as contas puras sobre a resposta de bmg_ler_pessoas — ligações com as rotas certas e o estado de cada
// uma, papel, entidades, avisos só com datas reais, linha do tempo da leitura, portal, filtros, pesquisa e mapa de decisão (com o
// cargo do decisor e as pessoas do edifício da lead ganha).
import { describe, expect, it } from "vitest";
import {
  adaptarPessoa, adaptarPessoas, comoPapel, contarPapeis, eventosPublicacao, filtrarPessoas, leadsDasPessoas, mapaDecisao, normalizarTelefone,
  textoPortal, type LeadMapa, type PessoaBmg, type Rotas,
} from "./pessoasBmg";
import { AGORA, LIDAS, PUBLICACAO_LUMEN, TERESA, ligLead, pessoa } from "./fixturasPessoasBmg";

const ROTAS: Rotas = { leads: true, edificios: true };
const cenario = (rotas: Rotas = ROTAS): PessoaBmg[] => adaptarPessoas(LIDAS.pessoas, rotas, AGORA);
const porNome = (ps: PessoaBmg[], n: string) => ps.find((p) => p.nome === n)!;
const lumen = () => leadsDasPessoas(LIDAS.pessoas).find((l) => l.id === "la")!;

describe("Pessoas BMG: adaptar a leitura", () => {
  it("ordena pelo nome e usa o id da pessoa", () => {
    const ps = cenario();
    expect(ps.map((p) => p.nome)).toEqual(["Ana Sobral", "Manuel Rocha", "Paulo Matias", "Teresa Almeida"]);
    expect(porNome(ps, "Teresa Almeida").id).toBe("c-teresa");
    expect(porNome(ps, "Teresa Almeida").entidades).toEqual(["Castilho 39", "Edifício Castilho 39"]);
    // sem repetidos (pelo nome normalizado)
    expect(adaptarPessoa(pessoa({ id: "x", nome: "X", entidades: ["Torre Lúmen", "torre lumen", " "] }), ROTAS, AGORA).entidades).toEqual(["Torre Lúmen"]);
    expect(normalizarTelefone("+351 934 555 010")).toBe("934555010");
    expect(normalizarTelefone("00351934555010")).toBe("934555010");
  });

  it("papel desconhecido fica «contacto» (nada de papel inventado)", () => {
    expect(comoPapel("decisor")).toBe("decisor");
    expect(comoPapel("chefe")).toBe("contacto");
    expect(comoPapel(null)).toBe("contacto");
    expect(adaptarPessoa(pessoa({ id: "x", nome: "X", papel: "outra coisa" }), ROTAS, AGORA).papel).toBe("contacto");
  });
});

describe("Pessoas BMG: ficha", () => {
  it("ligações com o papel em cada uma, o estado e as rotas reais (lead e edifício)", () => {
    const teresa = porNome(cenario(), "Teresa Almeida");
    const lead = teresa.ligacoes.find((l) => l.tipo === "lead")!;
    const ed = teresa.ligacoes.find((l) => l.tipo === "edificio")!;
    expect(lead).toMatchObject({ id: "lb", href: "/edificios/leads/lb", papel: "administrador", estado: "Lead · Ganha" });
    expect(ed).toMatchObject({ id: "e1", href: "/edificios/e1", papel: "administrador", estado: "Portal do cliente · desde 03/09/2026" });
    expect(porNome(cenario(), "Manuel Rocha").ligacoes[0]!.estado).toBe("Cliente · Ativo");
    expect(porNome(cenario(), "Paulo Matias").ligacoes[0]!.estado).toMatch(/^Lead · .+ · proposta apresentada$/);
    // sem a permissão ou sem o módulo: sem ligação (nada de botões mortos)
    const sem = porNome(cenario({ leads: false, edificios: false }), "Teresa Almeida");
    expect(sem.ligacoes.every((l) => l.href === null)).toBe(true);
  });

  it("último contacto e «Sem contacto há N dias» só com datas reais; próximo passo da lead em curso", () => {
    const paulo = porNome(cenario(), "Paulo Matias");
    expect(paulo.papel).toBe("decisor");
    expect(paulo.cargo).toBe("CEO");
    expect(paulo.ultimoContacto).toBe("2026-11-10T00:00:00+00:00");
    expect(paulo.avisos.map((a) => a.texto)).toEqual([
      "A proposta da lead «Torre Lumen» chegou ao dia 30 sem estado.",
      "Sem contacto há 41 dias (lead «Torre Lumen»).",
    ]);
    expect(paulo.proximo).toBe("2027-01-05");
    // Ana: sem nenhuma data de contacto → sem último contacto e sem aviso inventado
    const ana = porNome(cenario(), "Ana Sobral");
    expect(ana.ultimoContacto).toBeNull();
    expect(ana.avisos).toEqual([]);
    // lead fechada: sem «Sem contacto» mesmo com o último contacto antigo
    const velha = adaptarPessoa({ ...TERESA, ultimo_contacto: "2026-01-01T00:00:00Z", portal: null }, ROTAS, AGORA);
    expect(velha.avisos).toEqual([]);
    // ligada à lead à mão (ou pela cópia da lead ganha) e não como o contacto dela: sem os avisos da lead
    const aMao = adaptarPessoa(pessoa({ id: "m", nome: "M", ultimo_contacto: "2026-10-01T00:00:00Z",
      ligacoes: [ligLead({ id: "la", nome: "Torre Lumen", origens: ["manual"], alerta_d30: true, proposta_apresentada_em: "2026-11-10",
        ultimo_contacto: "2026-10-01T00:00:00Z" })] }), ROTAS, AGORA);
    expect(aMao.avisos).toEqual([]);
    const comCampo = adaptarPessoa(pessoa({ id: "m", nome: "M", ultimo_contacto: "2026-12-20T00:00:00Z",
      ligacoes: [ligLead({ id: "la", nome: "Torre Lumen", origens: ["lead.contacto", "manual"], alerta_d30: true, ultimo_contacto: "2026-10-01T00:00:00Z" })] }), ROTAS, AGORA);
    // o último contacto da PESSOA é recente (ex.: um pedido do portal), mas nesta lead foi há 81 dias: o aviso é o da lead
    expect(comCampo.avisos.map((a) => a.texto)).toEqual([
      "A proposta da lead «Torre Lumen» chegou ao dia 30 sem estado.", "Sem contacto há 81 dias (lead «Torre Lumen»).",
    ]);
    // contacto de duas leads: cada uma com a sua data; sem data numa lead → sem aviso nessa
    const duas = adaptarPessoa(pessoa({ id: "d", nome: "D", ultimo_contacto: "2026-12-20T00:00:00Z", ligacoes: [
      ligLead({ id: "l1", nome: "Lead Um", ultimo_contacto: "2026-12-20T00:00:00Z" }),
      ligLead({ id: "l2", nome: "Lead Dois", ultimo_contacto: "2026-09-01T00:00:00Z" }),
      ligLead({ id: "l3", nome: "Lead Três", ultimo_contacto: null }),
    ] }), ROTAS, AGORA);
    expect(duas.avisos.map((a) => a.texto)).toEqual(["Sem contacto há 111 dias (lead «Lead Dois»)."]);
  });

  it("linha do tempo: a da leitura, mais recente primeiro, sem datas inválidas nem repetidos (em|texto)", () => {
    const paulo = porNome(cenario(), "Paulo Matias");
    expect(paulo.eventos.map((e) => `${e.tipo}|${e.texto}`)).toEqual([
      "Proposta|Proposta apresentada na R2",
      "Etapa|Lead «Torre Lumen» em «R1»",
      "Reunião|R1",
      "Entrada|Lead «Torre Lumen» criada (Site)",
    ]);
    const teresa = porNome(cenario(), "Teresa Almeida");
    expect(teresa.eventos.map((e) => e.tipo)).toEqual(["Telefone", "Avaria", "Portal", "Fecho", "Entrada"]);
    expect(teresa.eventos[1]).toMatchObject({ texto: "Lâmpadas fundidas no hall (Edifício Castilho 39)", tom: "ocorrencia" });
    expect(teresa.avisos.map((a) => a.curto)).toEqual(["1 pedido"]);
    const sujo = adaptarPessoa(pessoa({ id: "z", nome: "Z", eventos: [
      { em: "2026-12-01", tipo: "Portal", texto: "A", tom: "portal" }, { em: "2026-12-01", tipo: "Portal", texto: "A", tom: "portal" },
      { em: "não é data", tipo: "Etapa", texto: "B", tom: "marco" }, { em: "2026-12-05", tipo: "Outro", texto: "C", tom: "desconhecido" },
    ] }), ROTAS, AGORA);
    expect(sujo.eventos.map((e) => `${e.texto}|${e.tom}`)).toEqual(["C|marco", "A|portal"]);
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
    expect(contarPapeis(ps).map((x) => [x.nome, x.total, x.aTratar])).toEqual([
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
  it("as leads das ligações (uma por id)", () => {
    expect(leadsDasPessoas(LIDAS.pessoas).map((l) => l.id).sort()).toEqual(["la", "lb", "lc"]);
    expect(lumen()).toMatchObject({ nome: "Torre Lumen", etapa: "followup_r3", resultado: null, proposta_apresentada_em: "2026-11-10", decisor_cargo: "CEO" });
    expect(leadsDasPessoas(LIDAS.pessoas).find((l) => l.id === "lb")).toMatchObject({ resultado: "ganha", edificio_id: "e1" });
  });

  it("decide quem é decisor; os outros da mesma empresa ficam como contactos", () => {
    const m = mapaDecisao(lumen(), cenario(), ROTAS);
    expect(m.href).toBe("/edificios/leads/la");
    expect(m.decide.map((x) => [x.nome, x.texto, x.nota])).toEqual([["Paulo Matias", "Decisor · CEO", "Sem contacto há 41 dias."]]);
    expect(m.decisorPorIdentificar).toBeNull();
    expect(m.contactos.map((x) => [x.nome, x.texto])).toEqual([["Ana Sobral", "Contacto · Procurement"]]);
  });

  it("lead ganha: entram as pessoas do edifício em que se tornou, cada uma com o papel que lá tem", () => {
    const castilho = leadsDasPessoas(LIDAS.pessoas).find((l) => l.id === "lb")!;
    const m = mapaDecisao(castilho, cenario(), ROTAS);
    expect(m.decide).toEqual([]);
    expect(m.decisorPorIdentificar).toBeNull();
    expect(m.contactos.map((x) => [x.nome, x.texto, x.nota])).toEqual([
      ["Manuel Rocha", "Contacto", null], ["Teresa Almeida", "Administrador · Administradora", "Pode aprovar no portal."],
    ]);
  });

  it("com o cargo do decisor mas sem pessoa nesse cargo: «por identificar»", () => {
    const l: LeadMapa = { id: "lx", nome: "Hotel Sol", etapa: "entrada", resultado: null, proposta_apresentada_em: null, edificio_id: null, decisor_cargo: "Board", podeEditar: true, organizationId: "o1" };
    const rui = adaptarPessoa(pessoa({ id: "c-rui", nome: "Rui Sousa", entidade: "Hotel Sol", cargo: "Arquiteto", ligacoes: [ligLead({ id: "lx", nome: "Hotel Sol" })] }), ROTAS, AGORA);
    const m = mapaDecisao(l, [rui], ROTAS);
    expect(m.decide).toEqual([]);
    expect(m.decisorPorIdentificar).toBe("Board");
    expect(m.contactos.map((x) => x.nome)).toEqual(["Rui Sousa"]);
    // o cargo vem da ligação à lead na leitura
    const lida = pessoa({ id: "c-rui", nome: "Rui Sousa", entidade: "Hotel Sol", cargo: "Arquiteto", ligacoes: [ligLead({ id: "lx", nome: "Hotel Sol", decisor_cargo: "Board" })] });
    expect(mapaDecisao(leadsDasPessoas([lida])[0]!, [rui], ROTAS).decisorPorIdentificar).toBe("Board");
    // alguém com o papel de decisor na lead, mesmo marcado «Filtra»: não há decisor por identificar
    const chefe = adaptarPessoa(pessoa({ id: "c-ze", nome: "Zé", papel: "decisor",
      ligacoes: [ligLead({ id: "lx", nome: "Hotel Sol", papel: "decisor", influencia: "filtra" })] }), ROTAS, AGORA);
    const comChefe = mapaDecisao(l, [rui, chefe], ROTAS);
    expect(comChefe.decisorPorIdentificar).toBeNull();
    expect(comChefe.filtra.map((x) => x.nome)).toEqual(["Zé"]);
    // sem cargo do decisor na lead: nada de «por identificar» inventado
    expect(mapaDecisao({ ...l, decisor_cargo: null }, [rui], ROTAS).decisorPorIdentificar).toBeNull();
  });
});
