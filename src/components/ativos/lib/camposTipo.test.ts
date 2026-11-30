// P3b: a lógica pura dos campos por tipo. A validação espelha patrimonio_campos_aplicar (mesmos limites e formatos); o que se envia é só o que mudou.
import { describe, expect, it } from "vitest";
import {
  camposTipoDaResposta, camposTipoParaEnviar, chavesQueSePerdem, defsDesativadasDoAtivo, defsDoAtivo, emFalta, textoDoValor, validarCamposTipo, valoresDoAtivo,
  type DefCampo,
} from "./camposTipo";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null,
  textoMax: null, minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: null, nPorOpcao: {},
  ...p,
});

const LISTA = [
  { chave: "pt", rotuloPt: "Português", rotuloEn: "Portuguese", ativa: true },
  { chave: "es", rotuloPt: "Espanhol", rotuloEn: null, ativa: false },
];

describe("defsDoAtivo", () => {
  const defs = [
    def({ chave: "b", tipoDado: "texto", ordem: 20 }),
    def({ chave: "a", tipoDado: "texto", ordem: 10 }),
    def({ chave: "so_tablet", tipoDado: "texto", ordem: 30, subtipoId: "tablet" }),
    def({ chave: "off", tipoDado: "texto", ativo: false }),
    def({ chave: "outro_tipo", tipoDado: "texto", tipo: "telemovel" }),
    def({ chave: "outro_grupo", tipoDado: "texto", grupo: "estrutura" }),
  ];

  it("dá as ativas do tipo por ordem, e as do subtipo só com esse subtipo", () => {
    expect(defsDoAtivo(defs, "pessoa", "portatil", null).map((d) => d.chave)).toEqual(["a", "b"]);
    expect(defsDoAtivo(defs, "pessoa", "portatil", "tablet").map((d) => d.chave)).toEqual(["a", "b", "so_tablet"]);
    expect(defsDoAtivo(defs, "pessoa", "portatil", "outro").map((d) => d.chave)).toEqual(["a", "b"]);
  });

  it("um ativo de serviço não tem tipo (null)", () => {
    const servico = [def({ chave: "potencia", tipoDado: "numero", grupo: "servico", tipo: null })];
    expect(defsDoAtivo(servico, "servico", null, null).map((d) => d.chave)).toEqual(["potencia"]);
    expect(defsDoAtivo(servico, "pessoa", "portatil", null)).toEqual([]);
  });
});

describe("validarCamposTipo (espelha patrimonio_campos_aplicar)", () => {
  const d = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">) => def(p);

  it("texto: até texto_max (120 por omissão), sem caracteres de controlo", () => {
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto" })], { t: "x".repeat(121) })).toEqual({ t: "ativos.campos.val.texto" });
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto" })], { t: "x".repeat(120) })).toEqual({});
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto", textoMax: 5 })], { t: "123456" })).toEqual({ t: "ativos.campos.val.texto" });
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto" })], { t: "a\u0007b" })).toEqual({ t: "ativos.campos.val.texto" });
  });

  it("formatos fechados: imei (15 dígitos), mac e ipv4", () => {
    const imei = [d({ chave: "i", tipoDado: "texto", formato: "imei" })];
    expect(validarCamposTipo(imei, { i: "356938035643809" })).toEqual({});
    expect(validarCamposTipo(imei, { i: "35693803564380" })).toEqual({ i: "ativos.campos.val.imei" });
    const mac = [d({ chave: "m", tipoDado: "texto", formato: "mac" })];
    expect(validarCamposTipo(mac, { m: "00:1A:2B:3C:4D:5E" })).toEqual({});
    expect(validarCamposTipo(mac, { m: "00-1a-2b-3c-4d-5e" })).toEqual({});
    expect(validarCamposTipo(mac, { m: "001A2B3C4D5E" })).toEqual({ m: "ativos.campos.val.mac" });
    const ip = [d({ chave: "p", tipoDado: "texto", formato: "ipv4" })];
    expect(validarCamposTipo(ip, { p: "192.168.1.10" })).toEqual({});
    expect(validarCamposTipo(ip, { p: "256.1.1.1" })).toEqual({ p: "ativos.campos.val.ipv4" });
    expect(validarCamposTipo(ip, { p: "1.2.3" })).toEqual({ p: "ativos.campos.val.ipv4" });
  });

  it("texto com o formato de um segredo: recusado antes de ir para a base", () => {
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto" })], { t: "ABCDE-12345-FGHIJ-67890-KLMNO" })).toEqual({ t: "ativos.campos.val.segredo" });
    expect(validarCamposTipo([d({ chave: "t", tipoDado: "texto" })], { t: "4111 1111 1111 1111" })).toEqual({ t: "ativos.campos.val.segredo" });
  });

  it("numero: vírgula decimal, mínimo (0 por omissão), máximo, casas (2 por omissão)", () => {
    const n = [d({ chave: "n", tipoDado: "numero", minimo: 7, maximo: 49, casas: 1 })];
    expect(validarCamposTipo(n, { n: "15,6" })).toEqual({});
    expect(validarCamposTipo(n, { n: "15,64" })).toEqual({ n: "ativos.campos.val.numero" });
    expect(validarCamposTipo(n, { n: "6" })).toEqual({ n: "ativos.campos.val.numero" });
    expect(validarCamposTipo(n, { n: "50" })).toEqual({ n: "ativos.campos.val.numero" });
    expect(validarCamposTipo(n, { n: "abc" })).toEqual({ n: "ativos.campos.val.numero" });
    expect(validarCamposTipo([d({ chave: "n", tipoDado: "numero" })], { n: "1,25" })).toEqual({});
    expect(validarCamposTipo([d({ chave: "n", tipoDado: "numero" })], { n: "1,255" })).toEqual({ n: "ativos.campos.val.numero" });
    expect(validarCamposTipo([d({ chave: "n", tipoDado: "numero" })], { n: "-1" })).toEqual({ n: "ativos.campos.val.numero" });
  });

  it("inteiro: sem casas decimais, dentro dos limites", () => {
    const i = [d({ chave: "i", tipoDado: "inteiro", minimo: 1950, maximo: 2100 })];
    expect(validarCamposTipo(i, { i: "2020" })).toEqual({});
    expect(validarCamposTipo(i, { i: "2020,5" })).toEqual({ i: "ativos.campos.val.inteiro" });
    expect(validarCamposTipo(i, { i: "1949" })).toEqual({ i: "ativos.campos.val.inteiro" });
  });

  it("data: AAAA-MM-DD real entre 2000 e 2100", () => {
    const dt = [d({ chave: "d", tipoDado: "data" })];
    expect(validarCamposTipo(dt, { d: "2026-11-30" })).toEqual({});
    expect(validarCamposTipo(dt, { d: "2026-02-30" })).toEqual({ d: "ativos.campos.val.data" });
    expect(validarCamposTipo(dt, { d: "1999-12-31" })).toEqual({ d: "ativos.campos.val.data" });
    expect(validarCamposTipo(dt, { d: "2101-01-01" })).toEqual({ d: "ativos.campos.val.data" });
  });

  it("lista: só a chave de uma opção ativa; a desativada já guardada passa só se não mudou", () => {
    const l = [d({ chave: "l", tipoDado: "lista", opcoes: LISTA })];
    expect(validarCamposTipo(l, { l: "pt" })).toEqual({});
    expect(validarCamposTipo(l, { l: "xx" })).toEqual({ l: "ativos.campos.val.lista" });
    expect(validarCamposTipo(l, { l: "es" })).toEqual({ l: "ativos.campos.val.lista" });
    expect(validarCamposTipo(l, { l: "es" }, { inicial: { l: "es" } })).toEqual({});
  });

  it("sim_nao: um boolean; vazio é sem valor", () => {
    const s = [d({ chave: "s", tipoDado: "sim_nao" })];
    expect(validarCamposTipo(s, { s: true })).toEqual({});
    expect(validarCamposTipo(s, { s: null })).toEqual({});
  });

  it("obrigatório sem valor: erro (só quando se pede)", () => {
    const o = [d({ chave: "o", tipoDado: "texto", obrigatorio: true })];
    expect(validarCamposTipo(o, { o: "" })).toEqual({});
    expect(validarCamposTipo(o, { o: "" }, { exigirObrigatorios: true })).toEqual({ o: "ativos.campos.val.obrigatorio" });
    expect(validarCamposTipo(o, { o: "x" }, { exigirObrigatorios: true })).toEqual({});
  });
});

describe("camposTipoParaEnviar", () => {
  const defs = [
    def({ chave: "t", tipoDado: "texto" }),
    def({ chave: "n", tipoDado: "numero", casas: 1 }),
    def({ chave: "s", tipoDado: "sim_nao" }),
    def({ chave: "l", tipoDado: "lista", opcoes: LISTA }),
  ];

  it("envia só o que mudou, com o tipo certo, e null no que se apagou", () => {
    const inicial = { t: "a", n: 2, s: true, l: "pt" };
    const atual = valoresDoAtivo(inicial, defs);
    expect(camposTipoParaEnviar(inicial, atual, defs)).toEqual({});
    expect(camposTipoParaEnviar(inicial, { ...atual, t: "b", n: "3,5", s: false }, defs)).toEqual({ t: "b", n: 3.5, s: false });
    expect(camposTipoParaEnviar(inicial, { ...atual, t: "", n: "", s: null }, defs)).toEqual({ t: null, n: null, s: null });
  });

  it("manda null em TODAS as chaves que deixam de servir quando o tipo ou o subtipo mudam", () => {
    const todas = [...defs, def({ chave: "so_tablet", tipoDado: "texto", subtipoId: "tablet" }), def({ chave: "doutro_tipo", tipoDado: "texto", tipo: "telemovel" })];
    const inicial = { t: "a", so_tablet: "x", doutro_tipo: "y" };
    // O tipo passou a ser outro: nenhuma das definições do portátil serve (aplicaveis vazio).
    expect(camposTipoParaEnviar(inicial, {}, [])).toEqual({ t: null, so_tablet: null, doutro_tipo: null });
    // Só o subtipo mudou (deixou de ser tablet): só a chave do tablet cai.
    expect(camposTipoParaEnviar(inicial, valoresDoAtivo(inicial, defs), defs)).toEqual({ so_tablet: null, doutro_tipo: null });
  });

  it("os valores de definições desativadas do mesmo âmbito não se apagam ao gravar (só se apagam por escolha); os de outro âmbito sim", () => {
    const antigo = def({ chave: "antigo", tipoDado: "texto", ativo: false });
    const doutroSub = def({ chave: "doutro", tipoDado: "texto", ativo: false, subtipoId: "tablet" });
    const todas = [...defs, antigo, doutroSub];
    const inicial = { t: "a", antigo: "restos", doutro: "y" };
    const mantidas = defsDesativadasDoAtivo(todas, "pessoa", "portatil", null);
    expect(mantidas.map((d) => d.chave)).toEqual(["antigo"]);
    expect(camposTipoParaEnviar(inicial, valoresDoAtivo(inicial, defs), defs, mantidas)).toEqual({ doutro: null });
    expect(chavesQueSePerdem(inicial, defs, todas, mantidas).map((d) => d.chave)).toEqual(["doutro"]);
    // Apagar o valor de um campo desativado é uma escolha: null explícito.
    expect(camposTipoParaEnviar(inicial, { ...valoresDoAtivo(inicial, defs), antigo: "" }, defs, mantidas)).toEqual({ doutro: null });
  });

  it("chavesQueSePerdem diz que definições perdem o valor (para o aviso «Ao gravar perdem-se»)", () => {
    const todas = [...defs, def({ chave: "so_tablet", tipoDado: "texto", subtipoId: "tablet", rotuloPt: "IMEI dados" })];
    const perdidas = chavesQueSePerdem({ t: "a", so_tablet: "x" }, defs, todas);
    expect(perdidas.map((p) => p.chave)).toEqual(["so_tablet"]);
    expect(chavesQueSePerdem({ t: "a" }, defs, todas)).toEqual([]);
  });
});

describe("textoDoValor", () => {
  it("lista pelo rótulo (na língua), sim/não, número com vírgula e unidade, data pt, texto tal e qual", () => {
    expect(textoDoValor(def({ chave: "l", tipoDado: "lista", opcoes: LISTA }), "pt", "pt")).toBe("Português");
    expect(textoDoValor(def({ chave: "l", tipoDado: "lista", opcoes: LISTA }), "pt", "en")).toBe("Portuguese");
    expect(textoDoValor(def({ chave: "l", tipoDado: "lista", opcoes: LISTA }), "es", "en")).toBe("Espanhol");
    expect(textoDoValor(def({ chave: "l", tipoDado: "lista", opcoes: LISTA }), "zz", "pt")).toBe("zz");
    expect(textoDoValor(def({ chave: "s", tipoDado: "sim_nao" }), true, "pt")).toBe("Sim");
    expect(textoDoValor(def({ chave: "s", tipoDado: "sim_nao" }), false, "en")).toBe("No");
    expect(textoDoValor(def({ chave: "n", tipoDado: "numero", unidade: "GB" }), 15.5, "pt")).toBe("15,5 GB");
    expect(textoDoValor(def({ chave: "d", tipoDado: "data" }), "2026-11-30", "pt")).toBe("30/11/2026");
    expect(textoDoValor(def({ chave: "t", tipoDado: "texto" }), "abc", "pt")).toBe("abc");
  });
});

describe("emFalta e camposTipoDaResposta", () => {
  it("emFalta: as definições obrigatórias e ativas sem valor", () => {
    const defs = [def({ chave: "a", tipoDado: "texto", obrigatorio: true }), def({ chave: "b", tipoDado: "texto", obrigatorio: true }), def({ chave: "c", tipoDado: "texto" })];
    expect(emFalta({ a: "x" }, defs).map((d) => d.chave)).toEqual(["b"]);
    expect(emFalta({ a: "x", b: false }, defs).map((d) => d.chave)).toEqual([]);
  });

  it("camposTipoDaResposta só aceita um objeto com valores simples (o resto é ignorado)", () => {
    expect(camposTipoDaResposta({ a: "x", b: 2, c: true, d: null, e: { z: 1 }, f: [1] })).toEqual({ a: "x", b: 2, c: true });
    expect(camposTipoDaResposta(null)).toEqual({});
    expect(camposTipoDaResposta("x")).toEqual({});
  });
});
