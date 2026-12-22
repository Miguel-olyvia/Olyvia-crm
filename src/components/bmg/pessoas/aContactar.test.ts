// CRM → Pessoas BMG (redesenho 22/12): as contas da vista «A contactar» — o passo (só o registo mais recente; a lead sem registos),
// a fila por dia em Lisboa (semana seg–dom), a temperatura, os filtros com contagens, o URL, as vistas guardadas e a ação pendente.
import { describe, expect, it } from "vitest";
import { adaptarPessoa, type RegistoLido } from "./pessoasBmg";
import {
  CHAVE_ACAO, FILTROS_VAZIOS, VALIDADE_ACAO_MS, apagarVista, chaveVistas, diaDe, filaContactar, filtrar, filtrosDoUrl, filtrosParaUrl,
  diasDesdeContacto, emailValido, fimDaSemana, grupoDoDia, guardarAcao, guardarVista, hrefEmail, hrefTel, hrefWhatsapp, textoHaDias, lerAcao, lerVistas, marcadorPrazo, nFiltros, opcoesFiltros, passoDe,
  prazoExtenso, somarDias, temperatura, textoTemperatura, totalFila, vistaPorOmissao,
} from "./aContactar";
import { AGORA, ligEdificio, ligLead, pessoa } from "./fixturasPessoasBmg";

const ROTAS = { leads: true, edificios: true };
const reg = (x: Partial<RegistoLido> & { id: string; em: string }): RegistoLido => ({
  canal: "telefone", resumo: "Falámos", proximo_passo: null, proximo_em: null, por_nome: "Rui", oportunidade_id: null, edificio_id: null, ...x,
});
const P = (x: Parameters<typeof pessoa>[0]) => adaptarPessoa(pessoa(x), ROTAS, AGORA);

/** Armazém em memória (com a mesma forma do localStorage). */
function memoria(inicial: Record<string, string> = {}) {
  const m = new Map(Object.entries(inicial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
}

describe("aContactar: dias", () => {
  it("21/12/2026 é segunda: a semana acaba no domingo 27; ao domingo é o próprio dia", () => {
    expect(fimDaSemana("2026-12-21")).toBe("2026-12-27");
    expect(fimDaSemana("2026-12-27")).toBe("2026-12-27");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(diaDe("2026-12-20T23:30:00Z")).toBe("2026-12-20");
    expect(diaDe("2026-07-20T23:30:00Z")).toBe("2026-07-21"); // verão: Lisboa = UTC+1
    expect(diaDe("2026-12-24")).toBe("2026-12-24");
    expect(diaDe("lixo")).toBeNull();
  });

  it("marcador e prazo por extenso", () => {
    expect(marcadorPrazo("2026-12-18", "2026-12-21")).toBe("há 3 d");
    expect(marcadorPrazo("2026-12-21", "2026-12-21")).toBe("Hoje");
    expect(marcadorPrazo("2026-12-22", "2026-12-21")).toBe("Amanhã");
    expect(marcadorPrazo("2026-12-24", "2026-12-21")).toBe("Qui 24");
    expect(marcadorPrazo("2027-01-05", "2026-12-21")).toBe("05/01");
    expect(prazoExtenso("2026-12-18", "2026-12-21")).toBe("em atraso há 3 dias");
    expect(prazoExtenso("2026-12-20", "2026-12-21")).toBe("em atraso há 1 dia");
    expect(prazoExtenso("2026-12-21", "2026-12-21")).toBe("hoje");
  });

  it("grupos: atraso, hoje, esta semana (até domingo), depois disso fora; sem data = «semData»", () => {
    expect(grupoDoDia("2026-12-01", "2026-12-21")).toBe("atraso");
    expect(grupoDoDia("2026-12-21", "2026-12-21")).toBe("hoje");
    expect(grupoDoDia("2026-12-27", "2026-12-21")).toBe("semana");
    expect(grupoDoDia("2026-12-28", "2026-12-21")).toBeNull();
    expect(grupoDoDia(null, "2026-12-21")).toBe("semData");
  });
});

describe("aContactar: o passo", () => {
  it("do registo mais recente, com o nome da lead/edifício por onde veio e quem registou", () => {
    const p = P({ id: "a", nome: "A", ligacoes: [ligLead({ id: "la", nome: "Torre Lumen" })],
      registos: [reg({ id: "r2", em: "2026-12-20T10:00:00Z", proximo_passo: "Enviar proposta", proximo_em: "2026-12-23", oportunidade_id: "la", por_nome: "Rita" }),
        reg({ id: "r1", em: "2026-12-01T10:00:00Z", proximo_passo: "Antigo", proximo_em: "2026-12-02" })] });
    expect(passoDe(p)).toEqual({ texto: "Enviar proposta", em: "2026-12-23", origem: "registo", sobre: { tipo: "lead", id: "la", nome: "Torre Lumen" }, registoId: "r2", por: "Rita" });
  });

  it("o registo mais recente sem próximo passo = sem passo (não recorre aos anteriores nem à lead)", () => {
    const p = P({ id: "a", nome: "A", proxima_acao: "2027-01-05",
      registos: [reg({ id: "r2", em: "2026-12-20T10:00:00Z" }), reg({ id: "r1", em: "2026-12-01T10:00:00Z", proximo_passo: "Antigo", proximo_em: "2026-12-02" })] });
    expect(passoDe(p)).toBeNull();
  });

  it("mesmo fora de ordem, conta o mais recente pela data", () => {
    const p = P({ id: "a", nome: "A", registos: [reg({ id: "r1", em: "2026-12-01T10:00:00Z", proximo_passo: "Antigo" }), reg({ id: "r2", em: "2026-12-20T10:00:00Z" })] });
    expect(passoDe(p)).toBeNull();
  });

  it("só data ou só texto também é passo", () => {
    expect(passoDe(P({ id: "a", nome: "A", registos: [reg({ id: "r", em: "2026-12-20T10:00:00Z", proximo_em: "2026-12-22" })] }))).toMatchObject({ em: "2026-12-22", origem: "registo" });
    expect(passoDe(P({ id: "a", nome: "A", registos: [reg({ id: "r", em: "2026-12-20T10:00:00Z", proximo_passo: "Ligar" })] }))).toMatchObject({ texto: "Ligar", em: null });
  });

  it("sem nenhum registo: a próxima ação da lead (data → com data; texto → sem data)", () => {
    expect(passoDe(P({ id: "a", nome: "A", proxima_acao: "2027-01-05" }))).toMatchObject({ em: "2027-01-05", origem: "lead", texto: "Próxima ação da lead" });
    expect(passoDe(P({ id: "a", nome: "A", proxima_acao: "Ligar depois do Natal" }))).toMatchObject({ em: null, origem: "lead", texto: "Ligar depois do Natal" });
    expect(passoDe(P({ id: "a", nome: "A" }))).toBeNull();
  });
});

describe("aContactar: a fila", () => {
  const ps = [
    P({ id: "t", nome: "Teresa", registos: [reg({ id: "1", em: "2026-12-10T10:00:00Z", proximo_passo: "Rever", proximo_em: "2026-12-18" })] }),
    P({ id: "b", nome: "Bruno", registos: [reg({ id: "2", em: "2026-12-10T10:00:00Z", proximo_passo: "Rever", proximo_em: "2026-12-15" })] }),
    P({ id: "h", nome: "Hugo", registos: [reg({ id: "3", em: "2026-12-20T10:00:00Z", proximo_passo: "Ligar", proximo_em: "2026-12-21" })] }),
    P({ id: "s", nome: "Sara", registos: [reg({ id: "4", em: "2026-12-20T10:00:00Z", proximo_passo: "Visita", proximo_em: "2026-12-27" })] }),
    P({ id: "f", nome: "Futuro", registos: [reg({ id: "5", em: "2026-12-20T10:00:00Z", proximo_passo: "Mais tarde", proximo_em: "2026-12-28" })] }),
    P({ id: "n", nome: "Nada", registos: [reg({ id: "6", em: "2026-12-20T10:00:00Z", proximo_passo: "Sem data" })] }),
    P({ id: "z", nome: "Zé" }),
  ];
  it("agrupa por dia em Lisboa e ordena pela data (a mais antiga primeiro)", () => {
    const f = filaContactar(ps, AGORA);
    expect(f.atraso.map((x) => x.pessoa.id)).toEqual(["b", "t"]);
    expect(f.hoje.map((x) => x.pessoa.id)).toEqual(["h"]);
    expect(f.semana.map((x) => x.pessoa.id)).toEqual(["s"]);
    expect(f.semData.map((x) => x.pessoa.id)).toEqual(["n"]);
    expect(totalFila(f)).toBe(4);
  });
  it("vista por omissão: «A contactar» com atraso/hoje; senão a última usada; senão «Todas»", () => {
    expect(vistaPorOmissao(filaContactar(ps, AGORA), "todas")).toBe("contactar");
    const semUrgentes = filaContactar(ps.filter((p) => ["s", "z"].includes(p.id)), AGORA);
    expect(vistaPorOmissao(semUrgentes, null)).toBe("todas");
    expect(vistaPorOmissao(semUrgentes, "contactar")).toBe("contactar");
  });
});

describe("aContactar: temperatura", () => {
  const com = (dias: number | null) => ({ ultimoContacto: dias == null ? null : new Date(AGORA.getTime() - dias * 86_400_000).toISOString() });
  it("quente ≤ 14, morno 15–30, frio > 30, sem data = «sem» (nunca frio)", () => {
    expect(temperatura(com(0), AGORA)).toBe("quente");
    expect(temperatura(com(14), AGORA)).toBe("quente");
    expect(temperatura(com(15), AGORA)).toBe("morno");
    expect(temperatura(com(30), AGORA)).toBe("morno");
    expect(temperatura(com(31), AGORA)).toBe("frio");
    expect(temperatura(com(null), AGORA)).toBe("sem");
    expect(textoTemperatura(com(18), AGORA)).toBe("Morno · último contacto há 18 dias");
    expect(textoTemperatura(com(null), AGORA)).toBe("Sem registo de contacto");
  });
  it("conta dias de calendário em Lisboa (como a fila), não blocos de 24 h", () => {
    const meiaNoite = new Date("2026-12-21T00:30:00Z");
    expect(diasDesdeContacto("2026-12-20T23:30:00Z", meiaNoite)).toBe(1); // ontem às 23:30, há uma hora
    expect(textoHaDias("2026-12-20T23:30:00Z", meiaNoite)).toBe("há 1 dia");
    expect(textoHaDias("2026-12-21T00:10:00Z", meiaNoite)).toBe("hoje");
    // 6/12 23:00 → 21/12 00:30: 15 dias de calendário (em horas seriam 14 e pouco) → morno
    expect(temperatura({ ultimoContacto: "2026-12-06T23:00:00Z" }, meiaNoite)).toBe("morno");
    // verão: 20/07 23:30 UTC já é 21/07 em Lisboa
    expect(diasDesdeContacto("2026-07-20T23:30:00Z", new Date("2026-07-21T10:00:00Z"))).toBe(0);
  });
});

describe("aContactar: filtros", () => {
  const ps = [
    P({ id: "a", nome: "Ana", papel: "decisor", entidades: ["Torre Lumen"], ultimo_contacto: "2026-12-20T10:00:00Z",
      ligacoes: [ligLead({ id: "la", nome: "Torre Lumen", influencia: "decide" })] }),
    P({ id: "b", nome: "Bruno", papel: "administrador", entidades: ["torre lúmen"], ultimo_contacto: "2026-10-01T10:00:00Z",
      ligacoes: [ligLead({ id: "la", nome: "Torre Lumen", influencia: "filtra" }), ligEdificio({ id: "e1", nome: "Castilho" })] }),
    P({ id: "c", nome: "Carla", papel: "condomino", entidades: ["Castilho"], ligacoes: [ligEdificio({ id: "e1", nome: "Castilho" })] }),
  ];
  it("papel, influência (≥ 1 ligação), ligação, entidade (sem acentos/maiúsculas), temperatura e pesquisa", () => {
    const f = (x: Partial<typeof FILTROS_VAZIOS>) => filtrar(ps, { ...FILTROS_VAZIOS, ...x }, AGORA).map((p) => p.id);
    expect(f({ papel: "decisor" })).toEqual(["a"]);
    expect(f({ influencia: "filtra" })).toEqual(["b"]);
    expect(f({ ligacao: "edificio:e1" })).toEqual(["b", "c"]);
    expect(f({ entidade: "Torre Lumen" })).toEqual(["a", "b"]);
    expect(f({ temperatura: "frio" })).toEqual(["b"]);
    expect(f({ temperatura: "sem" })).toEqual(["c"]);
    expect(f({ texto: "carla" })).toEqual(["c"]);
    expect(f({ ligacao: "lead:la", temperatura: "quente" })).toEqual(["a"]);
    expect(nFiltros({ ...FILTROS_VAZIOS, papel: "decisor", texto: " x " })).toBe(2);
  });
  it("contagens de cada opção com os outros filtros aplicados", () => {
    const o = opcoesFiltros(ps, { ...FILTROS_VAZIOS, ligacao: "edificio:e1" }, AGORA);
    expect(o.papel.map((x) => [x.valor, x.n])).toEqual([["administrador", 1], ["condomino", 1]]);
    // a própria dimensão conta sem o seu filtro (para se poder trocar)
    expect(o.ligacao.map((x) => [x.rotulo, x.n])).toEqual([["Edifício · Castilho", 2], ["Lead · Torre Lumen", 2]]);
    expect(o.entidade.map((x) => x.n)).toEqual([1, 1]);
    expect(o.temperatura.map((x) => [x.valor, x.n])).toEqual([["frio", 1], ["sem", 1]]);
  });
});

describe("aContactar: URL e armazenamento", () => {
  it("filtros ↔ URL (valores inválidos caem; os outros parâmetros ficam)", () => {
    const f = { ...FILTROS_VAZIOS, texto: "rui", papel: "decisor" as const, ligacao: "lead:la", temperatura: "frio" as const };
    const sp = filtrosParaUrl(f, new URLSearchParams("pessoa=c1&vista=todas"));
    expect(sp.get("pessoa")).toBe("c1");
    expect(sp.get("vista")).toBe("todas");
    expect(filtrosDoUrl(sp)).toEqual(f);
    expect(filtrosDoUrl(new URLSearchParams("papel=rei&temp=gelado&lig=xpto&inf=manda"))).toEqual(FILTROS_VAZIOS);
    expect(filtrosParaUrl(FILTROS_VAZIOS, sp).toString()).toBe("pessoa=c1&vista=todas");
  });

  it("vistas guardadas por utilizador e empresa: guardar (mesmo nome substitui), apagar, JSON estragado = lista vazia", () => {
    const k = chaveVistas("u1", "o1");
    expect(k).not.toBe(chaveVistas("u2", "o1"));
    expect(k).not.toBe(chaveVistas("u1", "o2"));
    const st = memoria({ [k]: "{isto não é json" });
    expect(lerVistas(st, k)).toEqual([]);
    guardarVista(st, k, { nome: "Frios", filtros: { ...FILTROS_VAZIOS, temperatura: "frio" }, vista: "todas" });
    guardarVista(st, k, { nome: "Decisores", filtros: { ...FILTROS_VAZIOS, papel: "decisor" }, vista: "contactar" });
    expect(guardarVista(st, k, { nome: " frios ", filtros: { ...FILTROS_VAZIOS, temperatura: "morno" }, vista: "todas" }).map((v) => v.nome)).toEqual(["Decisores", "frios"]);
    expect(lerVistas(st, k).find((v) => v.nome === "frios")!.filtros.temperatura).toBe("morno");
    expect(apagarVista(st, k, "DECISORES").map((v) => v.nome)).toEqual(["frios"]);
    // entradas com outro formato saltam; filtros desconhecidos caem
    st.setItem(k, JSON.stringify([null, 3, { nome: "" }, { nome: "Boa", filtros: { papel: "rei", temperatura: "frio" }, vista: "outra" }]));
    expect(lerVistas(st, k)).toEqual([{ nome: "Boa", filtros: { ...FILTROS_VAZIOS, temperatura: "frio" }, vista: "todas" }]);
    // um armazém que rebenta não parte o ecrã
    const mau = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(lerVistas(mau, k)).toEqual([]);
    expect(() => guardarVista(mau, k, { nome: "X", filtros: FILTROS_VAZIOS, vista: "todas" })).not.toThrow();
  });

  it("ação pendente: válida 12 h, com canal conhecido", () => {
    const st = memoria();
    const t = AGORA.getTime();
    guardarAcao(st, { pessoaId: "c1", canal: "whatsapp", hora: t });
    expect(lerAcao(st, t + 60_000)).toEqual({ pessoaId: "c1", canal: "whatsapp", hora: t });
    expect(lerAcao(st, t + VALIDADE_ACAO_MS + 1)).toBeNull();
    st.setItem(CHAVE_ACAO, JSON.stringify({ pessoaId: "c1", canal: "pombo", hora: t }));
    expect(lerAcao(st, t)).toBeNull();
    st.setItem(CHAVE_ACAO, "{");
    expect(lerAcao(st, t)).toBeNull();
  });

  it("wa.me: só telemóvel PT (9 dígitos começados por 9 → 351) ou internacional com +/00 e 11–15 dígitos; corta no 1.º separador", () => {
    expect(hrefWhatsapp("934 111 222")).toBe("https://wa.me/351934111222");
    expect(hrefWhatsapp("+351 934 111 222")).toBe("https://wa.me/351934111222");
    expect(hrefWhatsapp("0034 612 345 678")).toBe("https://wa.me/34612345678");
    expect(hrefWhatsapp("912 345 678 / 213 000 000")).toBe("https://wa.me/351912345678");
    expect(hrefWhatsapp("912345678; 913000000")).toBe("https://wa.me/351912345678");
    expect(hrefWhatsapp("213 000 000")).toBeNull(); // fixo
    expect(hrefWhatsapp("351934111222")).toBeNull(); // sem + nem 00: ambíguo
    expect(hrefWhatsapp("+1 234")).toBeNull();
    expect(hrefWhatsapp("+12 3456 7890 1234 56")).toBeNull(); // 16 dígitos
    expect(hrefWhatsapp("21 000")).toBeNull();
    expect(hrefWhatsapp(null)).toBeNull();
  });

  it("tel: com o mesmo corte (e o + do início); sem dígitos, null", () => {
    expect(hrefTel("213 000 000 / 912 345 678")).toBe("tel:213000000");
    expect(hrefTel("+351 213 000 000 ext. 22")).toBe("tel:+351213000000");
    expect(hrefTel("210 000 111, geral")).toBe("tel:210000111");
    expect(hrefTel("sem número")).toBeNull();
    expect(hrefTel(null)).toBeNull();
  });

  it("mailto: só com email válido, codificado", () => {
    expect(hrefEmail("ana.sobral@lumen.pt")).toBe("mailto:ana.sobral%40lumen.pt");
    expect(hrefEmail(" ana+obras@lumen.pt ")).toBe("mailto:ana%2Bobras%40lumen.pt");
    expect(hrefEmail("ana sobral@lumen.pt")).toBeNull();
    expect(hrefEmail("ana@lumen")).toBeNull();
    expect(hrefEmail("x@y.pt?subject=ola")).toBe("mailto:x%40y.pt%3Fsubject%3Dola");
    expect(emailValido(null)).toBe(false);
  });
});
