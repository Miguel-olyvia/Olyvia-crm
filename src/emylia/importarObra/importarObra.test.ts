// 9/12: importar uma obra já vendida (a proposta da Mudelar com «bundles», várias casas de banho). A ligação ao Catálogo pelo SKU, as
// divisões, os totais, e a ação do motor: o negócio aceite, com o contrato assinado, as zonas e o plano da obra por aprovar.
import { describe, expect, it } from "vitest";
import { acoes, seed, tot } from "../motor";
import { faltaParaArrancar, retificacaoAceite } from "../preparacaoObra";
import { faltaParaAuto, parcelaDoArranquePorPagar } from "../parcelas";
import { CATALOGO_TODO } from "../catalogo";
import type { Produto } from "../v2/catalogoModelo";
import { daBaseAoOrcamento, divisaoDaLinha, duvidaIva, medDaDivisao, juntarLinhas, ligarLinhas, linhaDaObra, linhasIgnoradas, obraParaMotor, opcaoPagamento, skusDeProdutos, taxaDe, totaisDasLinhas } from "./ligar";
import type { LeadParaObra, ObraLida } from "./tipos";
import { comLead, procurarLeads } from "./ImportarObra";

const comSku = CATALOGO_TODO.filter((c) => c.sku);
const S1 = comSku[0], S2 = comSku[1];
const BASE: Produto = { id: "p-base", n: "Base de Duche STONE PLUS 75x200", custo: 150, un: "un", marca: "", fornecedor: "", data: "2026-12-01", no: null, sku: "DBBD0026", servico: S1.id };

const lida = (): ObraLida => ({
  cliente: { nome: "Paulo Peralta", telefone: "932 642 401", email: "paulo@exemplo.pt", rua: "Rua da Colónia 514, 3.º Dto", codigo_postal: "4410 191", localidade: "São Félix da Marinha" },
  referencias: { proposta: "P-2026-0297", contrato: "CC-2026-0336", processo: "MD 1586" },
  divisoes: [
    { nome: "Casa de banho comum", tipo: "casa de banho", area_m2: 4, pe_direito_m: 2.4, pavimento_m2: 5, revestimento_m2: 20, escolhas: null, notas: null },
    { nome: "casa de banho suite", tipo: "casa de banho", area_m2: null, pe_direito_m: null, pavimento_m2: null, revestimento_m2: null, escolhas: null, notas: null },
  ],
  linhas: [
    { sku: S1.sku!, descricao: S1.n, un: "UN", qt: 1, preco_un: 100, iva: 6, total: 100, bundle: "[BUNDLE] Base", divisao: "Casa de banho comum", detalhe: null },
    { sku: "DBBD0026", descricao: "Base de Duche STONE PLUS 75x200", un: "UN", qt: 1, preco_un: 291, iva: 23, total: 291, bundle: "[BUNDLE] Base", divisao: "Casa de banho comum", detalhe: null },
    { sku: S1.sku!, descricao: S1.n, un: "UN", qt: 2, preco_un: 100, iva: 6, total: 200, bundle: null, divisao: "Casa de Banho Suite", detalhe: null },
    { sku: S2.sku!.toLowerCase(), descricao: S2.n, un: S2.un, qt: 3, preco_un: 10, iva: 6, total: 30, bundle: null, divisao: "suite", detalhe: null },
    { sku: "XPTO9", descricao: "Tomada c/tampa", un: "un", qt: 2, preco_un: 8, iva: 23, total: 16, bundle: null, divisao: null, detalhe: null },
    { sku: null, descricao: "Linha sem quantidade", un: "un", qt: 0, preco_un: 5, iva: 23, total: 0, bundle: null, divisao: null, detalhe: null },
  ],
  totais: { subtotal_sem_iva: 637, desconto_pct: 5, desconto_valor: -31.85, total_sem_iva: 605.15 },
  pagamento: [{ pct: 50, quando: "Adjudicação" }, { pct: 25, quando: "Início da Obra" }, { pct: 25, quando: "Fim da Obra" }],
  resumo: "Duas casas de banho.", avisos: [],
});

describe("ligar a proposta ao Catálogo", () => {
  it("serviço pelo SKU (sem ligar a maiúsculas), produto pelo SKU procurado, o resto livre; linhas sem quantidade saem", () => {
    const L = ligarLinhas(lida(), CATALOGO_TODO, new Map([["DBBD0026", BASE]]));
    expect(L.map((l) => l.alvo.tipo)).toEqual(["servico", "produto", "servico", "servico", "livre"]);
    expect(L[4].porque).toMatch(/XPTO9/);
    expect(skusDeProdutos(lida(), CATALOGO_TODO)).toEqual(["DBBD0026", "XPTO9"]);
  });
  it("as linhas que não entram dizem-se; o IVA duvidoso também; o SKU que não se pôde procurar não «falta no Catálogo»", () => {
    expect(linhasIgnoradas(lida())).toEqual(["Linha sem quantidade (sem quantidade)"]);
    expect([duvidaIva(6), duvidaIva(null), duvidaIva(13)]).toEqual([null, "IVA não lido: ficou 23%", "IVA lido 13%: ficou 6%"]);
    const L = ligarLinhas(lida(), CATALOGO_TODO, new Map([["DBBD0026", BASE]]), new Set(["XPTO9"]));
    expect(L[4].porque).toMatch(/Não consegui procurar/);
  });
  it("com SKU, um serviço de nome igual não o apanha (fica livre); o mesmo serviço com IVA diferente fica em duas linhas", () => {
    const o = lida();
    o.linhas = [{ ...o.linhas[0], sku: "OUTRO1" }, { ...o.linhas[2], iva: 23 }];
    const L = ligarLinhas(o, CATALOGO_TODO, new Map());
    expect(L[0].alvo.tipo).toBe("livre");
    const J = juntarLinhas([...ligarLinhas(lida(), CATALOGO_TODO, new Map()).slice(0, 1), ...L.slice(1)]);
    expect(J.filter((j) => j.alvo.tipo === "servico").map((j) => j.iva).sort()).toEqual([23, 6]);
  });
  it("a divisão de cada linha é uma das divisões (sem ligar a acentos e maiúsculas; «suite» é a da suite; sem divisão, a primeira)", () => {
    const divs = ["Casa de banho comum", "Casa de banho suite"];
    expect(divisaoDaLinha("Casa de Banho Suite", divs)).toBe("Casa de banho suite");
    expect(divisaoDaLinha("suite", divs)).toBe("Casa de banho suite");
    expect(divisaoDaLinha(null, divs)).toBe("Casa de banho comum");
  });
  it("o mesmo serviço em duas divisões fica numa linha repartida pelas zonas", () => {
    const J = juntarLinhas(ligarLinhas(lida(), CATALOGO_TODO, new Map([["DBBD0026", BASE]])));
    const s1 = J.find((j) => j.alvo.tipo === "servico" && j.alvo.sid === S1.id)!;
    expect(s1.q).toBe(3);
    expect(s1.total).toBe(300);
    expect(s1.zonas).toEqual([{ z: "Casa de banho comum", q: 1 }, { z: "Casa de banho suite", q: 2 }]);
  });
  it("o desconto em percentagem sai do valor; os totais com IVA por linha; o pagamento numa das condições da app", () => {
    const m = obraParaMotor(lida(), ligarLinhas(lida(), CATALOGO_TODO, new Map([["DBBD0026", BASE]])));
    expect(m.desconto).toBe(5);
    expect(m.cp).toBe("4410-191");
    expect(m.linha).toBe("wc");
    expect(m.zonas).toEqual(["Casa de banho comum", "Casa de banho suite"]);
    expect(opcaoPagamento(m.pagamento)).toBe("50% + 25% no arranque + 25% no fim");
    const T = totaisDasLinhas([{ q: 1, pu: 100, iva: 6 }, { q: 1, pu: 100, iva: 23 }], 10);
    expect(T).toEqual({ subtotal: 200, semIva: 180, iva: 26.1, total: 206.1 });
    expect([taxaDe(0), taxaDe(6), taxaDe(23), taxaDe(null)]).toEqual([0, 6, 23, 23]);
    expect(linhaDaObra([{ tipo: "cozinha" }, { tipo: "casa de banho" }])).toBe("geral");
  });
});

describe("a ação do motor: importarObra", () => {
  it("cria o negócio aceite, com o contrato assinado, as linhas e preços do contrato, as zonas e o plano por aprovar", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const m = obraParaMotor(lida(), ligarLinhas(lida(), CATALOGO_TODO, new Map([["DBBD0026", BASE]])), { inicio: "2026-12-14" });
    const id = A.importarObra(m);
    expect(id).toBeGreaterThan(0);
    const d = S.deals.find((x) => x.id === id)!;
    expect(d.fase).toBe(5);
    expect(d.opsIndependente).toBe(true);
    expect(d.orc!.aceite).toBeTruthy();
    expect(d.orc!.contrato).toBe("assinado");
    expect(d.orc!.zonas).toEqual(["Casa de banho comum", "Casa de banho suite"]);
    expect(d.orc!.inicioObra).toBe("2026-12-14");
    expect(d.f.cp).toBe("4410-191");
    expect(d.f.pagamento).toBe("50% + 25% no arranque + 25% no fim");
    // o produto vai à visita sem o serviço que traz (a instalação é a linha do contrato)
    expect(d.visita.prod).toEqual([expect.objectContaining({ id: "p-base", q: 1, pvp: 291 })]);
    expect(d.visita.prod![0].svc).toBeUndefined();
    const s1 = d.orc!.linhas.find((l) => l.t === "svc" && l.sid === S1.id)!;
    expect(s1).toMatchObject({ q: 3, pu: 100, zonas: [{ z: "Casa de banho comum", q: 1 }, { z: "Casa de banho suite", q: 2 }] });
    // o total sem IVA é o do contrato (637 com 5% de desconto)
    expect(Math.round(tot(d, S).pf * 100) / 100).toBe(605.15);
    expect(d.obra.plano?.estado).toBe("por aprovar");
    expect(d.obra.plano!.tasks.length).toBeGreaterThan(0);
    // 9/12 (Operações à parte): sem pagamento, medidas nem encomenda de cliente, o plano aprova-se e a obra arranca
    expect(d.fin.pago).toBe(false);
    expect(faltaParaArrancar(d, null, S)).toEqual(["aprovar o plano"]);
    expect(faltaParaAuto(S, d)).toEqual([]);
    expect(retificacaoAceite(d)).toBe(true);
    A.aprovarPlano(id);
    expect(d.obra.plano!.estado).toBe("aprovado");
    expect(faltaParaArrancar(d, null, S)).toEqual([]);
    expect(parcelaDoArranquePorPagar(S, d)).toBeNull();
  });
  it("sem proposta nem contrato: orçamento estimado pelas divisões (repartido pelas zonas), venda direta aceite e plano por aprovar", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const o = lida();
    o.linhas = []; o.totais = {}; o.pagamento = [];
    const m = obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true });
    const id = A.importarObra(m);
    expect(id).toBeGreaterThan(0);
    const d = S.deals.find((x) => x.id === id)!;
    expect(d.linha).toBe("wc");
    expect(d.orc!.vendaDireta).toBe(true);
    expect(d.orc!.contrato).toBeNull();
    expect(d.orc!.aceite).toBeTruthy();
    expect(d.fase).toBe(5);
    expect(d.opsIndependente).toBe(true);
    // a casa de banho comum tem 5 m² de pavimento; a suite, sem medidas, vale a típica (4 m²): o pavimento soma 9 e reparte-se
    expect(d.visita.med.pav).toBe(9);
    const pav = d.orc!.linhas.find((l) => l.t === "svc" && l.sid === "pav");
    expect(pav).toMatchObject({ q: 9, zonas: [{ z: "Casa de banho comum", q: 5 }, { z: "Casa de banho suite", q: 4 }] });
    expect(d.orc!.linhas.filter((l) => l.t === "svc").length).toBeGreaterThan(2);
    expect(d.obra.plano?.estado).toBe("por aprovar");
    expect(d.obra.plano!.tasks.length).toBeGreaterThan(0);
    expect(d.hist.some((h) => /Medidas por confirmar:.*Casa de banho suite: pavimento, paredes/.test(h.t))).toBe(true);
  });
  it("as medidas de uma divisão: as lidas, a área com o pé direito dá as paredes, sem nada as típicas; outras divisões não têm pacote", () => {
    expect(medDaDivisao({ tipo: "casa de banho", area_m2: 4, pe_direito_m: 2.5, pavimento_m2: null, revestimento_m2: null }).med).toEqual({ pav: 4, par: 20, pts: 3, pcs: 3 });
    expect(medDaDivisao({ tipo: "cozinha", area_m2: null, pe_direito_m: null, pavimento_m2: 12, revestimento_m2: 8 }).med).toEqual({ pav: 12, par: 8, pts: 2, pcs: 8 });
    expect(medDaDivisao({ tipo: "sala", area_m2: 20, pe_direito_m: null, pavimento_m2: null, revestimento_m2: null }).lid).toBeNull();
  });
  it("sem linhas e sem casa de banho nem cozinha não cria", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const o = lida(); o.linhas = []; o.divisoes = [{ ...o.divisoes[0], tipo: "sala", nome: "Sala" }];
    expect(A.importarObra(obraParaMotor(o, []))).toBe(-1);
  });
  it("só pavimento (9/12, MD1487): remoção e assentamento do pavimento do Catálogo pelos m²; sem os m² não cria", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const o = lida(); o.linhas = []; o.totais = {}; o.pagamento = [];
    o.divisoes = [{ ...o.divisoes[0], nome: "Sala", tipo: "pavimento", area_m2: null, pavimento_m2: null, revestimento_m2: null }];
    expect(daBaseAoOrcamento(medDaDivisao(o.divisoes[0]))).toBe(false);
    expect(A.importarObra(obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true }))).toBe(-1);
    o.divisoes = [{ ...o.divisoes[0], pavimento_m2: 32 }, { ...o.divisoes[0], nome: "Quarto", pavimento_m2: 12 }];
    expect(medDaDivisao(o.divisoes[0])).toMatchObject({ lid: null, pavimento: true, med: { pav: 32 } });
    const id = A.importarObra(obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true }));
    expect(id).toBeGreaterThan(0);
    const d = S.deals.find((x) => x.id === id)!;
    expect(d.linha).toBe("geral");
    const svc = d.orc!.linhas.filter((l) => l.t === "svc");
    expect(svc.map((l) => l.t === "svc" && l.sid).sort()).toEqual(["demol", "pav"]);
    expect(svc.find((l) => l.t === "svc" && l.sid === "pav")).toMatchObject({ q: 44, zonas: [{ z: "Sala", q: 32 }, { z: "Quarto", q: 12 }] });
    expect(d.opsIndependente).toBe(true);
    expect(d.obra.plano!.tasks.length).toBeGreaterThan(0);
  });
  it("uma casa de banho com o pavimento da sala: o pavimento soma-se à linha da casa de banho", () => {
    const S = seed(); S.role = "direcao";
    const o = lida(); o.linhas = []; o.totais = {}; o.pagamento = [];
    o.divisoes = [o.divisoes[0], { ...o.divisoes[0], nome: "Sala", tipo: "pavimento", area_m2: null, pavimento_m2: 20, revestimento_m2: null }];
    const avisos: string[] = [];
    const A2 = acoes(S, (x) => { avisos.push(`${x.msg} ${x.sub ?? ""}`); }, (fn) => fn());
    const id = A2.importarObra(obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true }));
    expect(avisos.filter((x) => /não foi importada/.test(x))).toEqual([]);
    const d = S.deals.find((x) => x.id === id)!;
    expect(d.linha).toBe("wc");
    const pav = d.orc!.linhas.find((l) => l.t === "svc" && l.sid === "pav");
    expect(pav).toMatchObject({ q: 25, zonas: [{ z: "Casa de banho comum", q: 5 }, { z: "Sala", q: 20 }] });
  });
  it("sem nome não cria", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const m = { ...obraParaMotor(lida(), []), nome: "" };
    expect(A.importarObra(m)).toBe(-1);
  });
  it("sem o Catálogo (9/12, MD1487 na lead 1076): o orçamento sem linhas não importa e a lead fica como estava", () => {
    const S = seed(); S.role = "direcao"; S.svc = {} as typeof S.svc;
    const A = acoes(S, () => {}, (fn) => fn());
    const lead = S.deals.find((d) => !d.perdido && !d.anulado && d.fase < 2 && !d.orc)!;
    const antes = structuredClone(lead);
    const o = lida(); o.linhas = []; o.totais = {}; o.pagamento = [];
    o.divisoes = [{ ...o.divisoes[0], nome: "Quarto", tipo: "pavimento", area_m2: null, pavimento_m2: 13, revestimento_m2: null }];
    expect(A.importarObra({ ...obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true }), negocioId: lead.id })).toBe(-1);
    expect(S.deals.find((d) => d.id === lead.id)).toEqual(antes);
  });
  it("numa lead que já existe: o mesmo negócio (número, pessoa, comercial, histórico) fica aceite com a obra; não se cria outro", () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const lead = S.deals.find((d) => !d.perdido && !d.anulado && d.fase < 2 && !d.orc)!;
    const antes = { n: S.deals.length, seq: S.seq, nome: lead.nome, dono: lead.dono, hist: lead.hist.length };
    const o = lida(); o.linhas = []; o.totais = {}; o.pagamento = [];
    const id = A.importarObra({ ...obraParaMotor(o, [], { semContrato: true }), negocioId: lead.id });
    expect(id).toBe(lead.id);
    expect(S.deals.length).toBe(antes.n);
    expect(S.seq).toBe(antes.seq);
    const d = S.deals.find((x) => x.id === id)!;
    expect(d).toBe(lead);
    expect(d.nome).toBe(antes.nome);
    expect(d.dono).toBe(antes.dono);
    expect(d.hist.length).toBeGreaterThan(antes.hist);
    expect(d.orc!.vendaDireta).toBe(true);
    expect(d.fase).toBe(5);
    expect(d.opsIndependente).toBe(true);
    expect(d.obra.plano?.estado).toBe("por aprovar");
    // uma lead já com proposta aceite não recebe outra obra
    expect(A.importarObra({ ...obraParaMotor(o, [], { semContrato: true }), negocioId: lead.id })).toBe(-1);
  });
  it("procurar a lead pelo nome sem acentos, pelo número ou pelo telefone; os dados da lead valem para a pessoa", () => {
    const L: LeadParaObra[] = [
      { id: 1023, nome: "José Antão", tel: "+351 912 345 678", email: "ja@ex.pt", morada: "", cp: "", localidade: "Porto", fase: "Visita", servico: "Casa de banho" },
      { id: 1024, nome: "Maria Lopes", tel: "", email: "", morada: "Rua A", cp: "4000-001", localidade: "Porto", fase: "Contacto", servico: "" },
    ];
    expect(procurarLeads(L, "jose antao").map((l) => l.id)).toEqual([1023]);
    expect(procurarLeads(L, "1024").map((l) => l.id)).toEqual([1024]);
    expect(procurarLeads(L, "912345").map((l) => l.id)).toEqual([1023]);
    const o = lida();
    const c = comLead({ ...o, cliente: { ...o.cliente, nome: "José Manuel Antão", rua: "Rua do Contrato" } }, L[0]);
    expect(c.cliente).toMatchObject({ nome: "José Antão", telefone: "+351 912 345 678", rua: "Rua do Contrato" });
    expect(c.avisos.some((a) => /não é o da lead/.test(a))).toBe(false);
    expect(comLead({ ...o, cliente: { ...o.cliente, nome: "Rui Costa" } }, L[0]).avisos[0]).toMatch(/não é o da lead/);
  });
});
