// P3: os campos da ficha (marca, modelo, fornecedor, garantia, código antigo, IT, horímetro, IMEI). A validação local espelha a da base
// (patrimonio_detalhes_aplicar, ATV60 a ATV63, e as CHECK de ativo): o mesmo campo, a mesma regra. O que vai para a base é só o que mudou.
import { describe, expect, it } from "vitest";
import {
  DETALHES_VAZIOS, aceitaHorimetro, aceitaIt, detalhesDoAtivo, detalhesParaEnviar, eTelemovel, ultimaLeituraDasRequisicoes, validarDetalhes,
  type ContextoDetalhes, type DetalhesFicha,
} from "./detalhesAtivo";
import { argumentosDoAtivo, validarAtivo, type CamposAtivo } from "./validarAtivo";
import { ativoDaLinha } from "./tipos";

const HOJE = "2026-06-15";
const portatil: ContextoDetalhes = { grupo: "pessoa", tipo: "portatil", forma: "comprado", dataCompra: "2026-01-10", inicioAluguer: "", numSerie: "" };
const com = (parcial: Partial<DetalhesFicha>): DetalhesFicha => ({ ...DETALHES_VAZIOS, ...parcial });
const lixo = (n: number): string => "x".repeat(n);

describe("onde cada campo existe", () => {
  it("IT só em portátil (pessoa) e eletrónica (estrutura); horímetro só em serviço; IMEI só em telemóvel (pessoa)", () => {
    expect(aceitaIt("pessoa", "portatil")).toBe(true);
    expect(aceitaIt("estrutura", "eletronica")).toBe(true);
    expect(aceitaIt("pessoa", "telemovel")).toBe(false);
    expect(aceitaIt("estrutura", "portatil")).toBe(false);
    expect(aceitaIt("servico", "")).toBe(false);
    expect(aceitaHorimetro("servico")).toBe(true);
    expect(aceitaHorimetro("pessoa")).toBe(false);
    expect(eTelemovel("pessoa", "telemovel")).toBe(true);
    expect(eTelemovel("estrutura", "telemovel")).toBe(false);
  });
});

describe("detalhesDoAtivo", () => {
  it("sem ativo, tudo vazio", () => {
    expect(detalhesDoAtivo(null)).toEqual(DETALHES_VAZIOS);
  });

  it("lê os campos da ficha como texto de formulário (números sem zeros à toa, horas com vírgula)", () => {
    const a = ativoDaLinha({
      id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900,
      marca: "Dell", modelo: "Latitude 5440", fornecedor_id: "f1", garantia_ate: "2028-01-10", codigo_antigo: "PC-0007",
      it_nome_pc: "PC-ANA-01", it_sistema: "Windows 11", it_ram_gb: 16, it_disco_gb: 512,
    });
    expect(a).not.toBeNull();
    expect(detalhesDoAtivo(a)).toEqual({
      marca: "Dell", modelo: "Latitude 5440", fornecedorId: "f1", garantiaAte: "2028-01-10", codigoAntigo: "PC-0007",
      itNomePc: "PC-ANA-01", itSistema: "Windows 11", itRamGb: "16", itDiscoGb: "512", horimetroHoras: "", horimetroEm: "",
    });
    const m = ativoDaLinha({ id: "m1", grupo: "servico", nome: "Berbequim", cat_equipamento_id: "c1", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 300, horimetro_horas: 1234.5, horimetro_em: "2026-05-01" });
    expect(detalhesDoAtivo(m)).toMatchObject({ horimetroHoras: "1234,5", horimetroEm: "2026-05-01" });
  });
});

describe("validarDetalhes", () => {
  it("o que está vazio é válido (todos os campos são opcionais)", () => {
    expect(validarDetalhes(DETALHES_VAZIOS, portatil, HOJE)).toEqual({});
  });

  it("marca até 60, modelo até 80, código antigo até 60, sistema até 60 caracteres", () => {
    expect(validarDetalhes(com({ marca: lixo(60), modelo: lixo(80), codigoAntigo: lixo(60), itSistema: lixo(60) }), portatil, HOJE)).toEqual({});
    expect(validarDetalhes(com({ marca: lixo(61) }), portatil, HOJE).marcaFicha).toBe("ativos.val.marca");
    expect(validarDetalhes(com({ modelo: lixo(81) }), portatil, HOJE).modeloFicha).toBe("ativos.val.modeloFicha");
    expect(validarDetalhes(com({ codigoAntigo: lixo(61) }), portatil, HOJE).codigoAntigo).toBe("ativos.val.codigoAntigo");
    expect(validarDetalhes(com({ itSistema: lixo(61) }), portatil, HOJE).itSistema).toBe("ativos.val.itSistema");
  });

  it("o nome do computador: só letras, dígitos e hífen, até 63", () => {
    expect(validarDetalhes(com({ itNomePc: "PC-ANA-01" }), portatil, HOJE)).toEqual({});
    expect(validarDetalhes(com({ itNomePc: "pc ana" }), portatil, HOJE).itNomePc).toBe("ativos.val.itNomePc");
    expect(validarDetalhes(com({ itNomePc: "pc_ana" }), portatil, HOJE).itNomePc).toBe("ativos.val.itNomePc");
    expect(validarDetalhes(com({ itNomePc: lixo(64) }), portatil, HOJE).itNomePc).toBe("ativos.val.itNomePc");
    expect(validarDetalhes(com({ itNomePc: lixo(63) }), portatil, HOJE)).toEqual({});
  });

  it("RAM de 1 a 4096 GB e disco de 1 a 1 000 000 GB, inteiros", () => {
    expect(validarDetalhes(com({ itRamGb: "16", itDiscoGb: "512" }), portatil, HOJE)).toEqual({});
    for (const mau of ["0", "4097", "1,5", "abc", "-8"]) expect(validarDetalhes(com({ itRamGb: mau }), portatil, HOJE).itRam, mau).toBe("ativos.val.itRam");
    for (const mau of ["0", "1000001", "2,5"]) expect(validarDetalhes(com({ itDiscoGb: mau }), portatil, HOJE).itDisco, mau).toBe("ativos.val.itDisco");
    expect(validarDetalhes(com({ itRamGb: "4096", itDiscoGb: "1000000" }), portatil, HOJE)).toEqual({});
  });

  it("os campos de IT não se validam (nem se enviam) num tipo que não os tem", () => {
    const telemovel: ContextoDetalhes = { ...portatil, tipo: "telemovel" };
    expect(validarDetalhes(com({ itNomePc: "pc ana", itRamGb: "0" }), telemovel, HOJE)).toEqual({});
  });

  it("horímetro: só serviço, >= 0 e com uma casa decimal; a data da leitura não é futura", () => {
    const servico: ContextoDetalhes = { grupo: "servico", tipo: "", forma: "comprado", dataCompra: "2026-01-10", inicioAluguer: "", numSerie: "" };
    expect(validarDetalhes(com({ horimetroHoras: "1234,5", horimetroEm: "2026-06-01" }), servico, HOJE)).toEqual({});
    expect(validarDetalhes(com({ horimetroHoras: "0" }), servico, HOJE)).toEqual({});
    expect(validarDetalhes(com({ horimetroHoras: "12,34" }), servico, HOJE).horimetro).toBe("ativos.val.horimetro");
    expect(validarDetalhes(com({ horimetroHoras: "-1" }), servico, HOJE).horimetro).toBe("ativos.val.horimetro");
    expect(validarDetalhes(com({ horimetroHoras: "1000000000" }), servico, HOJE).horimetro).toBe("ativos.val.horimetro");
    expect(validarDetalhes(com({ horimetroHoras: "10", horimetroEm: "2026-06-16" }), servico, HOJE).horimetroEm).toBe("ativos.val.horimetroEm");
    expect(validarDetalhes(com({ horimetroHoras: "10", horimetroEm: "1999-12-31" }), servico, HOJE).horimetroEm).toBe("ativos.val.horimetroEm");
    // Num ativo que não é de serviço o horímetro não existe: ignora-se.
    expect(validarDetalhes(com({ horimetroHoras: "-1" }), portatil, HOJE)).toEqual({});
  });

  it("apagar só a data da leitura e manter as horas não se envia: o erro diz-o junto da data (a base diria ATV60 «horimetro_em: obrigatória com horas»)", () => {
    const servico: ContextoDetalhes = { grupo: "servico", tipo: "", forma: "comprado", dataCompra: "2026-01-10", inicioAluguer: "", numSerie: "" };
    const aberto = com({ horimetroHoras: "10", horimetroEm: "2026-06-01" });
    expect(validarDetalhes(com({ horimetroHoras: "10", horimetroEm: "" }), servico, HOJE, aberto).horimetroEm).toBe("ativos.val.horimetroEmFalta");
    // Apagar as duas é válido (a leitura sai), e mudar só as horas também (a base põe a de hoje).
    expect(validarDetalhes(com({ horimetroHoras: "", horimetroEm: "" }), servico, HOJE, aberto)).toEqual({});
    expect(validarDetalhes(com({ horimetroHoras: "20", horimetroEm: "2026-06-01" }), servico, HOJE, aberto)).toEqual({});
    // Num registo novo (nada a perder), horas sem data são válidas: a base põe a de hoje.
    expect(validarDetalhes(com({ horimetroHoras: "10", horimetroEm: "" }), servico, HOJE)).toEqual({});
    // Fora de um ativo de serviço o horímetro não existe: não se valida.
    expect(validarDetalhes(com({ horimetroHoras: "10", horimetroEm: "" }), portatil, HOJE, aberto)).toEqual({});
  });

  it("a garantia não pode ser antes da compra (ou do início do aluguer), e tem de ser uma data real", () => {
    expect(validarDetalhes(com({ garantiaAte: "2028-01-10" }), portatil, HOJE)).toEqual({});
    expect(validarDetalhes(com({ garantiaAte: "2026-01-10" }), portatil, HOJE)).toEqual({});
    expect(validarDetalhes(com({ garantiaAte: "2025-12-31" }), portatil, HOJE).garantia).toBe("ativos.val.garantiaAntesCompra");
    expect(validarDetalhes(com({ garantiaAte: "2026-02-30" }), portatil, HOJE).garantia).toBe("ativos.val.garantia");
    expect(validarDetalhes(com({ garantiaAte: "2101-01-01" }), portatil, HOJE).garantia).toBe("ativos.val.garantia");
    const alugado: ContextoDetalhes = { ...portatil, forma: "alugado", dataCompra: "", inicioAluguer: "2026-03-01" };
    expect(validarDetalhes(com({ garantiaAte: "2026-02-28" }), alugado, HOJE).garantia).toBe("ativos.val.garantiaAntesCompra");
  });

  it("o IMEI de um telemóvel (o número de série) tem 15 dígitos; noutros tipos o número de série é livre", () => {
    const telemovel: ContextoDetalhes = { ...portatil, tipo: "telemovel" };
    expect(validarDetalhes(DETALHES_VAZIOS, { ...telemovel, numSerie: "356938035643809" }, HOJE)).toEqual({});
    expect(validarDetalhes(DETALHES_VAZIOS, { ...telemovel, numSerie: "" }, HOJE)).toEqual({});
    expect(validarDetalhes(DETALHES_VAZIOS, { ...telemovel, numSerie: "12345" }, HOJE).numSerie).toBe("ativos.val.imei");
    expect(validarDetalhes(DETALHES_VAZIOS, { ...telemovel, numSerie: "35693803564380A" }, HOJE).numSerie).toBe("ativos.val.imei");
    expect(validarDetalhes(DETALHES_VAZIOS, { ...portatil, numSerie: "SN-12345" }, HOJE)).toEqual({});
  });
});

describe("detalhesParaEnviar: só o que mudou, e o que se apaga vai a null", () => {
  it("nada mudou: nada vai", () => {
    expect(detalhesParaEnviar(com({ marca: "Dell" }), com({ marca: "Dell" }), portatil)).toEqual({});
    expect(detalhesParaEnviar(DETALHES_VAZIOS, DETALHES_VAZIOS, portatil)).toEqual({});
  });

  it("um registo novo leva só o que foi preenchido, com os números como números", () => {
    const novo = com({ marca: " Dell ", modelo: "Latitude", fornecedorId: "f1", garantiaAte: "2028-01-10", codigoAntigo: "PC-7", itNomePc: "PC-01", itSistema: "Windows 11", itRamGb: "16", itDiscoGb: "512" });
    expect(detalhesParaEnviar(novo, DETALHES_VAZIOS, portatil)).toEqual({
      marca: "Dell", modelo: "Latitude", fornecedor_id: "f1", garantia_ate: "2028-01-10", codigo_antigo: "PC-7",
      it_nome_pc: "PC-01", it_sistema: "Windows 11", it_ram_gb: 16, it_disco_gb: 512,
    });
  });

  it("apagar um campo manda null; mudar um só campo manda só esse", () => {
    expect(detalhesParaEnviar(com({ marca: "" }), com({ marca: "Dell", modelo: "X" }), portatil)).toEqual({ marca: null, modelo: null });
    expect(detalhesParaEnviar(com({ marca: "Dell", modelo: "Y" }), com({ marca: "Dell", modelo: "X" }), portatil)).toEqual({ modelo: "Y" });
  });

  it("um tipo sem IT não leva IT, e um que deixou de o ter apaga o que lá estava", () => {
    const telemovel: ContextoDetalhes = { ...portatil, tipo: "telemovel" };
    expect(detalhesParaEnviar(com({ itNomePc: "PC-01", itRamGb: "8" }), DETALHES_VAZIOS, telemovel)).toEqual({});
    expect(detalhesParaEnviar(com({ itNomePc: "PC-01" }), com({ itNomePc: "PC-01" }), telemovel)).toEqual({ it_nome_pc: null });
  });

  it("o horímetro (só em serviço): horas como número e a data da leitura; apagar as horas apaga a data", () => {
    const servico: ContextoDetalhes = { grupo: "servico", tipo: "", forma: "comprado", dataCompra: "2026-01-10", inicioAluguer: "", numSerie: "" };
    expect(detalhesParaEnviar(com({ horimetroHoras: "1234,5", horimetroEm: "2026-06-01" }), DETALHES_VAZIOS, servico)).toEqual({ horimetro_horas: 1234.5, horimetro_em: "2026-06-01" });
    expect(detalhesParaEnviar(com({ horimetroHoras: "" }), com({ horimetroHoras: "10", horimetroEm: "2026-06-01" }), servico)).toEqual({ horimetro_horas: null, horimetro_em: null });
    expect(detalhesParaEnviar(com({ horimetroHoras: "10", horimetroEm: "2026-06-01" }), DETALHES_VAZIOS, portatil)).toEqual({});
  });

  it("ao editar, mudar só as horas não envia a data antiga (a base põe a de hoje); mudar também a data envia as duas; mudar só a data envia só a data", () => {
    const servico: ContextoDetalhes = { grupo: "servico", tipo: "", forma: "comprado", dataCompra: "2026-01-10", inicioAluguer: "", numSerie: "" };
    const inicial = com({ horimetroHoras: "10", horimetroEm: "2026-05-01" });
    expect(detalhesParaEnviar(com({ horimetroHoras: "25,5", horimetroEm: "2026-05-01" }), inicial, servico)).toEqual({ horimetro_horas: 25.5 });
    expect(detalhesParaEnviar(com({ horimetroHoras: "25,5", horimetroEm: "2026-06-10" }), inicial, servico)).toEqual({ horimetro_horas: 25.5, horimetro_em: "2026-06-10" });
    expect(detalhesParaEnviar(com({ horimetroHoras: "10", horimetroEm: "2026-06-10" }), inicial, servico)).toEqual({ horimetro_em: "2026-06-10" });
    // Num ativo sem leitura, horas sem data: só as horas (a base põe a de hoje).
    expect(detalhesParaEnviar(com({ horimetroHoras: "7" }), DETALHES_VAZIOS, servico)).toEqual({ horimetro_horas: 7 });
  });
});

describe("a ligação ao formulário do ativo (validarAtivo e argumentosDoAtivo)", () => {
  const base: CamposAtivo = {
    grupo: "pessoa", nome: "Portátil Ana", tipo: "portatil", catEquipamentoId: "", codigo: "", numSerie: "", dataCompra: "2026-01-10", valorCompra: "900",
    valorResidual: "", vidaMeses: "36", manutencaoAno: "", centroCustoId: "", localizacao: "", notas: "", forma: "comprado", vidaOrigem: "manual",
    vidaCatalogoMeses: null, rendaMensal: "", inicioAluguer: "", fimAluguer: "", armazemId: "", modalidade: "", modalidadeInicial: "",
  };

  it("um registo sem campos da ficha não leva p_detalhes (como antes)", () => {
    expect(argumentosDoAtivo(base)).not.toHaveProperty("p_detalhes");
    expect(argumentosDoAtivo({ ...base, detalhes: DETALHES_VAZIOS, detalhesIniciais: DETALHES_VAZIOS })).not.toHaveProperty("p_detalhes");
  });

  it("os campos da ficha juntam-se à modalidade no mesmo p_detalhes", () => {
    const args = argumentosDoAtivo({ ...base, modalidade: "permuta", detalhes: com({ marca: "Dell", itRamGb: "16" }), detalhesIniciais: DETALHES_VAZIOS });
    expect(args.p_detalhes).toEqual({ modalidade: "permuta", marca: "Dell", it_ram_gb: 16 });
  });

  it("só o que mudou em edição, sem modalidade se esta não mudou", () => {
    const args = argumentosDoAtivo({ ...base, detalhes: com({ marca: "Dell", modelo: "B" }), detalhesIniciais: com({ marca: "Dell", modelo: "A" }) });
    expect(args.p_detalhes).toEqual({ modelo: "B" });
  });

  it("os erros dos campos da ficha entram nos do formulário, com o IMEI no número de série", () => {
    expect(validarAtivo({ ...base, detalhes: com({ itNomePc: "pc ana" }), detalhesIniciais: DETALHES_VAZIOS }).itNomePc).toBe("ativos.val.itNomePc");
    expect(validarAtivo({ ...base, tipo: "telemovel", numSerie: "123", detalhes: DETALHES_VAZIOS, detalhesIniciais: DETALHES_VAZIOS }).numSerie).toBe("ativos.val.imei");
    expect(validarAtivo({ ...base, detalhes: DETALHES_VAZIOS, detalhesIniciais: DETALHES_VAZIOS })).toEqual({});
  });

  it("a data da leitura apagada com as horas mantidas é recusada no formulário (o que a leitura abriu entra em validarAtivo)", () => {
    const aberto = com({ horimetroHoras: "10", horimetroEm: "2026-05-01" });
    const servico: CamposAtivo = { ...base, grupo: "servico", tipo: "", catEquipamentoId: "c1" };
    expect(validarAtivo({ ...servico, detalhes: com({ horimetroHoras: "10", horimetroEm: "" }), detalhesIniciais: aberto }).horimetroEm).toBe("ativos.val.horimetroEmFalta");
    expect(validarAtivo({ ...servico, detalhes: com({ horimetroHoras: "12", horimetroEm: "2026-05-01" }), detalhesIniciais: aberto }).horimetroEm).toBeUndefined();
  });
});

describe("ultimaLeituraDasRequisicoes: a última leitura do horímetro vinda das requisições (só se lê, nunca se altera)", () => {
  const req = (p: { saidaEm: string; horimetroSaida?: number | null; regressoEm?: string | null; horimetroRegresso?: number | null }) => ({
    saidaEm: p.saidaEm, horimetroSaida: p.horimetroSaida ?? null, regressoEm: p.regressoEm ?? null, horimetroRegresso: p.horimetroRegresso ?? null,
  });

  it("sem requisições, ou sem nenhuma leitura, não há leitura", () => {
    expect(ultimaLeituraDasRequisicoes([])).toBeNull();
    expect(ultimaLeituraDasRequisicoes([req({ saidaEm: "2026-05-01T09:00:00Z", regressoEm: "2026-05-01T17:00:00Z" })])).toBeNull();
  });

  it("devolve a mais recente por data, seja de uma saída ou de um regresso, com o dia em Lisboa", () => {
    const lista = [
      req({ saidaEm: "2026-05-01T09:00:00Z", horimetroSaida: 100, regressoEm: "2026-05-01T17:00:00Z", horimetroRegresso: 108.5 }),
      req({ saidaEm: "2026-06-02T08:00:00Z", horimetroSaida: 120 }),
    ];
    expect(ultimaLeituraDasRequisicoes(lista)).toEqual({ horas: 120, em: "2026-06-02" });
    expect(ultimaLeituraDasRequisicoes([lista[0]])).toEqual({ horas: 108.5, em: "2026-05-01" });
  });

  it("uma leitura de ontem à noite em Lisboa não passa para o dia seguinte em UTC, e vice-versa", () => {
    // 23:30 UTC de 30/06 já é 00:30 de 01/07 em Lisboa (verão).
    expect(ultimaLeituraDasRequisicoes([req({ saidaEm: "2026-06-30T23:30:00Z", horimetroSaida: 5 })])).toEqual({ horas: 5, em: "2026-07-01" });
  });

  it("ignora datas ilegíveis", () => {
    expect(ultimaLeituraDasRequisicoes([req({ saidaEm: "lixo", horimetroSaida: 9 })])).toBeNull();
  });
});
