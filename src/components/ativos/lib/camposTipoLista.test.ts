// P3b: a lista de ativos com os campos por tipo (pesquisa nos valores, filtros por característica), a leitura da resposta da base, o formulário de uma definição e os erros ATV85 a ATV90.
import { describe, expect, it } from "vitest";
import { ativosCamposTranslations } from "@/translations/ativosCampos";
import { dadosDaEdicao, dadosDoFormulario, formularioDaDef, opcoesParaEnviar, validarFormularioDef } from "./camposDef";
import type { DefCampo } from "./camposTipo";
import { camposTipoLidosDaResposta, chaveDoRotulo, chaveDoTipo } from "./camposTipoLeitura";
import { chaveDoCampoTipo, chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";
import { camposDoGrupo, contarFiltrosCampos, filtrarAtivos, passaCampos, semCamposDoGrupo } from "./filtrarAtivos";
import { ativoDaLinha, type Ativo } from "./tipos";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}-${p.tipo ?? "x"}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null,
  textoMax: null, minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: 0, nPorOpcao: {}, ...p,
});

const BASE: Ativo = {
  id: "x", grupo: "pessoa", tipo: "portatil", nome: "Portátil", codigo: null, numSerie: null, catEquipamentoId: null, dataCompra: "2026-01-15", valorCompra: 1200, valorResidual: 0,
  vidaMeses: 36, manutencaoAno: 0, centroCustoId: null, localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null, desativadoNota: null,
  catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null, armazem: null,
  armazemLigado: false, ocupacoes: [],
};
const ativo = (p: Partial<Ativo>): Ativo => ({ ...BASE, ...p });

const TECLADO = def({ chave: "teclado", tipoDado: "lista", opcoes: [{ chave: "pt", rotuloPt: "Português", rotuloEn: "Portuguese", ativa: true }, { chave: "us", rotuloPt: "Americano", rotuloEn: null, ativa: true }] });
const CARREGADOR = def({ chave: "carregador", tipoDado: "sim_nao" });
const PROCESSADOR = def({ chave: "processador", tipoDado: "texto" });
// A mesma chave num tipo diferente (telemóvel): um ativo de outro tipo nunca passa por ela.
const TECLADO_TEL = def({ chave: "teclado", tipoDado: "lista", tipo: "telemovel", opcoes: [{ chave: "pt", rotuloPt: "Português", rotuloEn: null, ativa: true }] });
const DEFS = [TECLADO, CARREGADOR, PROCESSADOR, TECLADO_TEL];

const LISTA = [
  ativo({ id: "a1", nome: "Ana", camposTipo: { teclado: "pt", carregador: true, processador: "Intel Core i7" } }),
  ativo({ id: "a2", nome: "Rui", camposTipo: { teclado: "us", carregador: false } }),
  ativo({ id: "a3", nome: "Sem valores" }),
  ativo({ id: "a4", nome: "Telemóvel", tipo: "telemovel", camposTipo: { teclado: "pt" } }),
];

describe("os filtros por característica", () => {
  it("lista: a opção pedida; um ativo sem valor, ou de outro tipo, não passa (chave + grupo + tipo)", () => {
    expect(passaCampos(LISTA[0], { [TECLADO.id]: "pt" }, DEFS)).toBe(true);
    expect(passaCampos(LISTA[1], { [TECLADO.id]: "pt" }, DEFS)).toBe(false);
    expect(passaCampos(LISTA[2], { [TECLADO.id]: "pt" }, DEFS)).toBe(false);
    expect(passaCampos(LISTA[3], { [TECLADO.id]: "pt" }, DEFS)).toBe(false);
    expect(passaCampos(LISTA[3], { [TECLADO_TEL.id]: "pt" }, DEFS)).toBe(true);
  });

  it("sim/não: «sim» só deixa passar o verdadeiro e «nao» só o falso", () => {
    expect(passaCampos(LISTA[0], { [CARREGADOR.id]: "sim" }, DEFS)).toBe(true);
    expect(passaCampos(LISTA[1], { [CARREGADOR.id]: "sim" }, DEFS)).toBe(false);
    expect(passaCampos(LISTA[1], { [CARREGADOR.id]: "nao" }, DEFS)).toBe(true);
    expect(passaCampos(LISTA[2], { [CARREGADOR.id]: "nao" }, DEFS)).toBe(false);
  });

  it("vazio (ou uma definição que já não existe) não filtra, e o contador só conta os pedidos", () => {
    expect(LISTA.every((a) => passaCampos(a, {}, DEFS))).toBe(true);
    expect(passaCampos(LISTA[2], { [TECLADO.id]: "" }, DEFS)).toBe(true);
    expect(passaCampos(LISTA[2], { "id-que-nao-existe": "x" }, DEFS)).toBe(true);
    expect(contarFiltrosCampos({ a: "pt", b: "", c: "sim" })).toBe(2);
  });

  it("filtrarAtivos junta o filtro ao resto: estado, pesquisa e características", () => {
    expect(filtrarAtivos(LISTA, "todos", "", false, "todos", undefined, { [TECLADO.id]: "us" }, DEFS).map((a) => a.id)).toEqual(["a2"]);
    expect(filtrarAtivos(LISTA, "todos", "ana", false, "todos", undefined, { [TECLADO.id]: "us" }, DEFS)).toEqual([]);
  });
});

describe("os filtros por característica só valem no separador (grupo) onde foram escolhidos", () => {
  const TECNOLOGIA = def({
    chave: "tecnologia", tipoDado: "lista", grupo: "estrutura", tipo: "eletronica",
    opcoes: [{ chave: "laser", rotuloPt: "Laser", rotuloEn: null, ativa: true }, { chave: "termica", rotuloPt: "Térmica", rotuloEn: null, ativa: true }],
  });
  const TODAS = [...DEFS, TECNOLOGIA];
  const ESTRUTURA = [
    ativo({ id: "e1", nome: "Impressora laser", grupo: "estrutura", tipo: "eletronica", camposTipo: { tecnologia: "laser" } }),
    ativo({ id: "e2", nome: "Impressora térmica", grupo: "estrutura", tipo: "eletronica", camposTipo: { tecnologia: "termica" } }),
    ativo({ id: "e3", nome: "Mesa", grupo: "estrutura", tipo: "mobiliario" }),
  ];
  const MAQUINA = ativo({ id: "m1", nome: "Serra", grupo: "servico", tipo: null });

  it("o Teclado=PT escolhido em Pessoas não esvazia Estrutura nem Máquinas (antes tirava todos os ativos desses separadores)", () => {
    const filtro = { [TECLADO.id]: "pt" };
    expect(filtrarAtivos(ESTRUTURA, "todos", "", false, "todos", undefined, filtro, TODAS).map((a) => a.id)).toEqual(["e1", "e2", "e3"]);
    expect(filtrarAtivos([MAQUINA], "todos", "", false, "todos", undefined, filtro, TODAS).map((a) => a.id)).toEqual(["m1"]);
    // E em Pessoas continua a filtrar: só o a1 (portátil com teclado PT).
    expect(filtrarAtivos([LISTA[0], LISTA[1], LISTA[2]], "todos", "", false, "todos", undefined, filtro, TODAS).map((a) => a.id)).toEqual(["a1"]);
  });

  it("um filtro de Estrutura continua a filtrar Estrutura e não toca em Pessoas", () => {
    const filtro = { [TECNOLOGIA.id]: "laser" };
    expect(filtrarAtivos(ESTRUTURA, "todos", "", false, "todos", undefined, filtro, TODAS).map((a) => a.id)).toEqual(["e1"]);
    expect(filtrarAtivos(LISTA, "todos", "", false, "todos", undefined, filtro, TODAS)).toHaveLength(LISTA.length);
  });

  it("camposDoGrupo devolve só os filtros pedidos do grupo (para o contador e o estado vazio) e semCamposDoGrupo só tira esses", () => {
    const filtro = { [TECLADO.id]: "pt", [CARREGADOR.id]: "", [TECNOLOGIA.id]: "laser" };
    expect(camposDoGrupo(filtro, TODAS, "pessoa")).toEqual({ [TECLADO.id]: "pt" });
    expect(camposDoGrupo(filtro, TODAS, "estrutura")).toEqual({ [TECNOLOGIA.id]: "laser" });
    expect(camposDoGrupo(filtro, TODAS, "servico")).toEqual({});
    expect(contarFiltrosCampos(camposDoGrupo(filtro, TODAS, "pessoa"))).toBe(1);
    // Limpar os de Pessoas mantém o de Estrutura (e descarta o vazio, que não conta).
    expect(semCamposDoGrupo(filtro, TODAS, "pessoa")).toEqual({ [TECNOLOGIA.id]: "laser" });
    expect(semCamposDoGrupo(filtro, TODAS, "estrutura")).toEqual({ [TECLADO.id]: "pt", [CARREGADOR.id]: "" });
    // Uma definição que já não existe não é de grupo nenhum: não conta num grupo e mantém-se ao limpar.
    expect(camposDoGrupo({ "id-que-nao-existe": "x" }, TODAS, "pessoa")).toEqual({});
    expect(semCamposDoGrupo({ "id-que-nao-existe": "x" }, TODAS, "pessoa")).toEqual({ "id-que-nao-existe": "x" });
  });
});

describe("a pesquisa nos valores dos campos por tipo", () => {
  const procurar = (texto: string) => filtrarAtivos(LISTA, "todos", texto, false, "todos", undefined, {}, DEFS).map((a) => a.id);

  it("procura nos valores de texto e nos rótulos (pt e en) da opção escolhida, sem acentos nem maiúsculas", () => {
    expect(procurar("core i7")).toEqual(["a1"]);
    // «Português» é o rótulo da opção «pt» do teclado do portátil (a1) e da opção «pt» do teclado do telemóvel (a4); o a2 (americano) e o a3 (sem valores) não entram.
    expect(procurar("portugues")).toEqual(["a1", "a4"]);
    expect(procurar("portuguese")).toEqual(["a1"]);
    expect(procurar("americano")).toEqual(["a2"]);
  });

  it("os valores de sim/não e de outros tipos não entram na pesquisa; sem definições não há nada a procurar", () => {
    expect(procurar("true")).toEqual([]);
    expect(filtrarAtivos(LISTA, "todos", "core i7", false)).toEqual([]);
  });
});

describe("a leitura da resposta", () => {
  it("lê as definições, os subtipos, as chaves fixas e as contagens; ignora o que não se lê", () => {
    const lidos = camposTipoLidosDaResposta({
      subtipos: [{ id: "s1", grupo: "pessoa", tipo: "portatil", chave: "tablet", rotulo_pt: "Tablet", rotulo_en: null, ordem: 10, ativo: true }, { id: "", grupo: "x" }],
      defs: [
        { id: "d1", grupo: "pessoa", tipo: "portatil", subtipo_id: "s1", chave: "imei_dados", rotulo_pt: "IMEI", tipo_dado: "texto", formato: "imei", obrigatorio: true, ordem: 5, ativo: true },
        { id: "d2", grupo: "servico", tipo: null, chave: "teclado", rotulo_pt: "Teclado", tipo_dado: "lista", opcoes: [{ chave: "pt", rotulo_pt: "Português", ativa: false }, { chave: "", rotulo_pt: "x" }] },
        { id: "d3", grupo: "pessoa", chave: "mau", rotulo_pt: "Mau", tipo_dado: "inventado" },
      ],
      fixos: { "pessoa/portatil": ["marca", "modelo"], "servico/-": ["horimetro_horas"] },
      pode_configurar: true,
      uso: [{ def_id: "d2", n: 4, opcoes: { pt: 3 } }],
    });
    expect(lidos.subtipos).toHaveLength(1);
    expect(lidos.defs.map((d) => d.chave)).toEqual(["imei_dados", "teclado"]);
    expect(lidos.defs[0]).toMatchObject({ subtipoId: "s1", formato: "imei", obrigatorio: true });
    expect(lidos.defs[0].nAtivos).toBeNull();
    expect(lidos.defs[1]).toMatchObject({ grupo: "servico", tipo: null, nAtivos: 4, nPorOpcao: { pt: 3 } });
    expect(lidos.defs[1].opcoes).toEqual([{ chave: "pt", rotuloPt: "Português", rotuloEn: null, ativa: false }]);
    expect(lidos.fixos["servico/-"]).toEqual(["horimetro_horas"]);
    expect(lidos.podeConfigurar).toBe(true);
    expect(chaveDoTipo("servico", null)).toBe("servico/-");
  });

  it("uma resposta que não é um objeto fica vazia (nunca rebenta nem inventa)", () => {
    expect(camposTipoLidosDaResposta(null)).toEqual({ subtipos: [], defs: [], fixos: {}, podeConfigurar: false });
    expect(camposTipoLidosDaResposta("x")).toEqual({ subtipos: [], defs: [], fixos: {}, podeConfigurar: false });
  });

  it("o ativo da lista traz o subtipo e os valores (patrimonio_json); a base antiga não traz as chaves", () => {
    const linha = { id: "a", grupo: "pessoa", tipo: "portatil", nome: "P", forma_aquisicao: "comprado", data_compra: "2026-01-01", subtipo_id: "s1", campos_tipo: { a: "x", b: 2, c: true, d: { z: 1 } } };
    expect(ativoDaLinha(linha)).toMatchObject({ subtipoId: "s1", camposTipo: { a: "x", b: 2, c: true } });
    expect(ativoDaLinha({ ...linha, subtipo_id: undefined, campos_tipo: undefined })).toMatchObject({ subtipoId: null, camposTipo: {} });
  });

  it("o identificador de um campo gera-se do nome (minúsculas, sem acentos, começa por letra, até 40)", () => {
    expect(chaveDoRotulo("Capa e película")).toBe("capa_e_pelicula");
    expect(chaveDoRotulo("  IMEI 2 (dual SIM) ")).toBe("imei_2_dual_sim");
    expect(chaveDoRotulo("2.ª cor")).toBe("c_2_cor");
    expect(chaveDoRotulo("x".repeat(60))).toHaveLength(40);
    expect(chaveDoRotulo("!!!")).toBe("");
  });
});

describe("o formulário de uma definição", () => {
  const f = (p: Partial<ReturnType<typeof formularioDaDef>> = {}) => ({ ...formularioDaDef(null), rotuloPt: "Cor", chave: "cor", ...p });

  it("valida o nome, o identificador, o segredo, os limites, a unidade e as opções", () => {
    expect(validarFormularioDef(f())).toEqual({});
    expect(validarFormularioDef(f({ rotuloPt: "" })).rotuloPt).toBe("ativos.campos.def.rotuloObrigatorio");
    expect(validarFormularioDef(f({ chave: "Cor!" })).chave).toBe("ativos.campos.def.chaveAjuda");
    expect(validarFormularioDef(f({ rotuloPt: "PIN do SIM", chave: "pin_sim" })).chave).toBe("ativos.campos.def.segredo");
    expect(validarFormularioDef(f({ rotuloPt: "PIN do SIM" })).rotuloPt).toBe("ativos.campos.def.segredo");
    expect(validarFormularioDef(f({ ajudaPt: "a palavra-passe é..." })).ajudaPt).toBe("ativos.campos.def.segredo");
    expect(validarFormularioDef(f({ tipoDado: "numero", minimo: "10", maximo: "5" })).maximo).toBe("ativos.campos.def.limites");
    expect(validarFormularioDef(f({ tipoDado: "inteiro", minimo: "1,5" })).minimo).toBe("ativos.campos.val.inteiro");
    expect(validarFormularioDef(f({ tipoDado: "numero", casas: "5" })).casas).toBe("ativos.campos.val.inteiro");
    for (const u of ["€", "EUR", "euros", "Euro", "usd", "%", "$", "US$"]) expect(validarFormularioDef(f({ tipoDado: "numero", unidade: u })).unidade, u).toBe("ativos.campos.def.unidadeAjuda");
    expect(validarFormularioDef(f({ tipoDado: "numero", unidade: "GB" }))).toEqual({});
    expect(validarFormularioDef(f({ tipoDado: "lista" })).opcoes).toBe("ativos.campos.def.opcoesFalta");
    const op = (rotuloPt: string) => ({ chave: null, rotuloPt, rotuloEn: "", ativa: true });
    expect(validarFormularioDef(f({ tipoDado: "lista", opcoes: [op("A"), op("a")] })).opcoes).toBe("ativos.campos.def.opcoesRepetida");
    expect(validarFormularioDef(f({ tipoDado: "lista", opcoes: [op("A"), op("B")] }))).toEqual({});
  });

  it("as opções novas ganham a chave do nome, sem repetir as que já existem", () => {
    const r = opcoesParaEnviar([{ chave: "vodafone", rotuloPt: "Vodafone", rotuloEn: "", ativa: true }, { chave: null, rotuloPt: "Vodafone", rotuloEn: "", ativa: true }, { chave: null, rotuloPt: "Ó!", rotuloEn: "x", ativa: false }]);
    expect(r.map((o) => o.chave)).toEqual(["vodafone", "vodafone_2", "o"]);
    expect(r[2]).toEqual({ chave: "o", rotulo_pt: "Ó!", rotulo_en: "x", ativa: false });
  });

  it("criar manda tudo, com o que não serve ao tipo de dado a null; editar manda só o que mudou", () => {
    const novo = dadosDoFormulario(f({ tipoDado: "numero", unidade: " pol. ", minimo: "7", maximo: "49", casas: "1", textoMax: "30" }), "pessoa", "portatil");
    expect(novo).toMatchObject({ grupo: "pessoa", tipo: "portatil", chave: "cor", tipo_dado: "numero", unidade: "pol.", minimo: 7, maximo: 49, casas: 1, texto_max: null, formato: null, opcoes: null });
    const existente = def({ chave: "cor", tipoDado: "texto", rotuloPt: "Cor", textoMax: 40 });
    const editado = { ...formularioDaDef(existente) };
    expect(dadosDaEdicao(editado, existente)).toEqual({});
    expect(dadosDaEdicao({ ...editado, rotuloPt: "Cor da capa", obrigatorio: true }, existente)).toEqual({ rotulo_pt: "Cor da capa", obrigatorio: true });
    // Mudar o tipo de dado (só possível sem valores) limpa o que já não serve.
    expect(dadosDaEdicao({ ...editado, tipoDado: "sim_nao" }, existente)).toEqual({ tipo_dado: "sim_nao", texto_max: null });
  });
});

describe("os erros ATV85 a ATV90", () => {
  const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

  it("são códigos conhecidos, com texto próprio em pt e en", () => {
    for (let n = 85; n <= 90; n += 1) {
      const c = `ATV${n}`;
      expect(CODIGOS_ATV as readonly string[]).toContain(c);
      expect(codigoAtv(erro(c))).toBe(c);
      expect(chaveDoErro(erro(c))).toBe(`ativos.erro.${c}`);
      expect(ativosCamposTranslations.pt[`ativos.erro.${c}`], `pt ${c}`).toBeTruthy();
      expect(ativosCamposTranslations.en[`ativos.erro.${c}`], `en ${c}`).toBeTruthy();
    }
  });

  it("a chave do campo vem do DETAIL («chave: motivo») e só nos ATV86 a ATV89", () => {
    expect(chaveDoCampoTipo(erro("ATV87", "imei_2: um IMEI tem 15 dígitos."))).toBe("imei_2");
    expect(chaveDoCampoTipo(erro("ATV89", "processador: campo obrigatório."))).toBe("processador");
    expect(chaveDoCampoTipo(erro("ATV88", "ab, cd: apague estes valores antes de mudar o tipo ou o subtipo."))).toBe("ab");
    expect(chaveDoCampoTipo(erro("ATV85", "O campo não existe."))).toBeNull();
    expect(chaveDoCampoTipo(erro("ATV90", "imei_2: em uso"))).toBeNull();
    expect(chaveDoCampoTipo(erro("ATV87", "sem chave legível"))).toBeNull();
  });
});
