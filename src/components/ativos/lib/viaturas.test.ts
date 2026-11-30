// P7: as viaturas nos Ativos. Lógica pura: a leitura tolerante do que `rpc_viaturas_patrimonio_listar` e `rpc_patrimonio_cedidos_listar` respondem, os km contratados contra os
// atuais, os meses que faltam ao contrato, os prazos do seguro e da inspeção, e o formulário do contrato (o cartão só aceita 4 dígitos; o IMEI, 15; só segue o que mudou).
import { describe, expect, it } from "vitest";
import {
  argumentosDoContrato, camposDoContrato, campoDoErroCedencia, campoDoErroViatura, chaveDoMotivo, CONTRATO_VAZIO, cedidosDaResposta, diasAte, estadoDoContrato, formatarKm, kmDoContrato, mesesEmFalta, motivoDaViatura, prazoDe,
  validarContrato, viaturasDaResposta, type CamposContrato, type ViaturaLista,
} from "./viaturas";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

const BRUTA = {
  id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", tipo: "van", estado: "active", combustivel: "diesel", propriedade: "renting",
  km_atuais: 42_000, km_lido_em: "2026-11-20",
  codigo: "BMG-VIA-26-0007", codigo_antigo: "F-12", contrato_inicio: "2025-01-01", contrato_fim: "2028-12-31", contrato_meses: 48, km_contratados: 120_000,
  manutencao_incluida: true, seguro_incluido: false, seguro_ate: "2027-02-01", seguro_isento: false, inspecao_ate: "2026-12-15", inspecao_isenta: false,
  cedencia: { id: "c1", org_utilizadora_id: "o2", empresa: "Mudelar", desde: "2026-10-01", ate: null, nota: "Obra do Porto" },
};

describe("viaturasDaResposta", () => {
  it("lê as viaturas, as cedidas, o total, as permissões e as empresas do grupo", () => {
    const lidas = viaturasDaResposta({
      viaturas: [BRUTA], cedidas: [{ cedencia_id: "c9", vehicle_id: "v9", matricula: "ZZ-99-ZZ", marca: "Fiat", modelo: "Ducato", codigo: "VIA-1", empresa_proprietaria: "BMGest", desde: "2026-01-01", ate: "2026-12-31" }],
      total: 1, truncado: false, pode_gerir: true, pode_ver_custos: false, empresas_grupo: [{ id: "o2", nome: "Mudelar" }],
    });
    expect(lidas.viaturas).toHaveLength(1);
    const v = lidas.viaturas[0];
    expect(v).toMatchObject({
      id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", estado: "active", kmAtuais: 42_000, codigo: "BMG-VIA-26-0007", codigoAntigo: "F-12",
      contratoInicio: "2025-01-01", contratoFim: "2028-12-31", contratoMeses: 48, kmContratados: 120_000, manutencaoIncluida: true, seguroIncluido: false,
      seguroAte: "2027-02-01", inspecaoAte: "2026-12-15", cedencia: { id: "c1", orgUtilizadoraId: "o2", empresa: "Mudelar", desde: "2026-10-01", ate: null, nota: "Obra do Porto" },
    });
    expect(lidas.cedidas).toEqual([{ cedenciaId: "c9", vehicleId: "v9", matricula: "ZZ-99-ZZ", marca: "Fiat", modelo: "Ducato", codigo: "VIA-1", empresaProprietaria: "BMGest", desde: "2026-01-01", ate: "2026-12-31" }]);
    expect(lidas).toMatchObject({ total: 1, truncado: false, podeGerir: true, podeVerCustos: false, empresasGrupo: [{ id: "o2", nome: "Mudelar" }] });
  });

  it("sem custos a base não manda a renda nem o valor do seguro (ficam nulos), e sem fleet.manage não manda o cartão, a Via Verde nem o GPS", () => {
    const v = viaturasDaResposta({ viaturas: [BRUTA], total: 1 }).viaturas[0];
    expect(v.rendaMensal).toBeNull();
    expect(v.seguroValor).toBeNull();
    expect(v.cartaoUltimos4).toBeNull();
    expect(v.viaVerdeId).toBeNull();
    expect(v.gpsImei).toBeNull();
    const com = viaturasDaResposta({
      viaturas: [{ ...BRUTA, renda_mensal: 480.5, seguro_valor: 900, cartao_combustivel_ultimos4: "4321", via_verde_id: "VV12345", gps_imei: "123456789012345" }], total: 1, pode_gerir: true, pode_ver_custos: true,
    }).viaturas[0];
    expect(com).toMatchObject({ rendaMensal: 480.5, seguroValor: 900, cartaoUltimos4: "4321", viaVerdeId: "VV12345", gpsImei: "123456789012345" });
  });

  it("uma viatura sem registo de património (a base não manda código nem contrato) lê-se com tudo nulo e a manutenção e o seguro a falso", () => {
    const v = viaturasDaResposta({ viaturas: [{ id: "v2", matricula: "CC-22-DD", marca: "Peugeot", modelo: "Partner", estado: "active", km_atuais: 10 }], total: 1 }).viaturas[0];
    expect(v).toMatchObject({ codigo: null, contratoInicio: null, contratoFim: null, kmContratados: null, manutencaoIncluida: false, seguroIncluido: false, cedencia: null, temRegisto: false });
    expect(viaturasDaResposta({ viaturas: [BRUTA], total: 1 }).viaturas[0].temRegisto).toBe(true);
  });

  it("uma resposta estranha dá zero viaturas e permissões falsas (nunca rebenta); uma viatura sem id ou matrícula fica de fora; um estado desconhecido lê-se como ativo", () => {
    for (const estranha of [null, undefined, "x", 3, [], {}]) {
      expect(viaturasDaResposta(estranha)).toMatchObject({ viaturas: [], cedidas: [], total: 0, truncado: false, podeGerir: false, podeVerCustos: false, empresasGrupo: [] });
    }
    expect(viaturasDaResposta({ viaturas: [{ id: "x" }, { matricula: "AA" }, { ...BRUTA, estado: "outro" }], total: 3 }).viaturas.map((v) => [v.id, v.estado])).toEqual([["v1", "active"]]);
  });
});

describe("cedidosDaResposta (as cedências recebidas por uma empresa)", () => {
  it("lê as viaturas e os ativos cedidos, só com o que a base manda (nunca custos)", () => {
    const c = cedidosDaResposta({
      viaturas: [{ cedencia_id: "c1", vehicle_id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", codigo: null, empresa_proprietaria: "BMGest", desde: "2026-01-01", ate: null }],
      ativos: [{ cedencia_id: "c2", ativo_id: "a1", codigo: "BMG-MAQ-26-0001", nome: "Berbequim", tipo: "ferramentas", grupo: "pessoa", empresa_proprietaria: "BMGest", desde: "2026-02-01", ate: "2026-03-01" }],
    });
    expect(c.viaturas).toHaveLength(1);
    expect(c.ativos).toEqual([{ cedenciaId: "c2", ativoId: "a1", codigo: "BMG-MAQ-26-0001", nome: "Berbequim", tipo: "ferramentas", grupo: "pessoa", empresaProprietaria: "BMGest", desde: "2026-02-01", ate: "2026-03-01" }]);
    expect(Object.keys(c.viaturas[0]).join(",")).not.toMatch(/renda|custo|valor/i);
  });

  it("uma resposta estranha dá listas vazias", () => {
    expect(cedidosDaResposta(null)).toEqual({ viaturas: [], ativos: [] });
    expect(cedidosDaResposta({ viaturas: "x", ativos: 3 })).toEqual({ viaturas: [], ativos: [] });
  });
});

describe("formatarKm", () => {
  it("separa os milhares com um espaço inseparável, também abaixo de 10 000 (o Intl de pt-PT escreveria «5000»)", () => {
    expect(formatarKm(42_000)).toBe("42 000");
    expect(formatarKm(5000)).toBe("5 000");
    expect(formatarKm(950)).toBe("950");
    expect(formatarKm(1_234_567)).toBe("1 234 567");
    expect(formatarKm(0)).toBe("0");
    expect(formatarKm(41_999.6)).toBe("42 000");
  });
});

describe("km contratados contra km atuais", () => {
  it("diz quantos faltam e a percentagem usada; passar do contratado é excedido", () => {
    expect(kmDoContrato({ kmAtuais: 42_000, kmContratados: 120_000 })).toEqual({ contratados: 120_000, atuais: 42_000, restantes: 78_000, excedido: false, percentagem: 35 });
    expect(kmDoContrato({ kmAtuais: 130_000, kmContratados: 120_000 })).toEqual({ contratados: 120_000, atuais: 130_000, restantes: -10_000, excedido: true, percentagem: 108 });
    expect(kmDoContrato({ kmAtuais: 0, kmContratados: 120_000 })?.percentagem).toBe(0);
  });

  it("sem km contratados não há comparação", () => {
    expect(kmDoContrato({ kmAtuais: 1, kmContratados: null })).toBeNull();
    expect(kmDoContrato({ kmAtuais: 1, kmContratados: 0 })).toBeNull();
  });
});

describe("meses em falta e estado do contrato", () => {
  it("conta os meses inteiros de hoje ao fim (o dia do mês conta)", () => {
    expect(mesesEmFalta("2027-03-15", "2026-11-30")).toBe(3);
    expect(mesesEmFalta("2027-03-30", "2026-11-30")).toBe(4);
    expect(mesesEmFalta("2026-12-31", "2026-12-31")).toBe(0);
    expect(mesesEmFalta("2026-12-30", "2026-12-31")).toBe(0);
    expect(mesesEmFalta(null, "2026-12-31")).toBeNull();
  });

  it("o estado: sem contrato, em vigor, a terminar em breve (3 meses ou menos) e terminado", () => {
    const base = { contratoInicio: "2025-01-01" as string | null, contratoFim: "2028-12-31" as string | null };
    expect(estadoDoContrato({ contratoInicio: null, contratoFim: null }, "2026-11-30")).toBe("semContrato");
    expect(estadoDoContrato(base, "2026-11-30")).toBe("vigor");
    expect(estadoDoContrato({ ...base, contratoFim: "2027-02-15" }, "2026-11-30")).toBe("terminaEmBreve");
    expect(estadoDoContrato({ ...base, contratoFim: "2026-11-29" }, "2026-11-30")).toBe("terminado");
    // Só com o início (sem fim) é um contrato sem data de fim: em vigor.
    expect(estadoDoContrato({ contratoInicio: "2025-01-01", contratoFim: null }, "2026-11-30")).toBe("vigor");
  });
});

describe("prazos do seguro e da inspeção", () => {
  it("dias até à data (negativo se já passou)", () => {
    expect(diasAte("2026-12-15", "2026-11-30")).toBe(15);
    expect(diasAte("2026-11-30", "2026-11-30")).toBe(0);
    expect(diasAte("2026-11-29", "2026-11-30")).toBe(-1);
    expect(diasAte(null, "2026-11-30")).toBeNull();
  });

  it("isento, sem data, vencido, a vencer (30 dias ou menos) e em dia", () => {
    expect(prazoDe(null, true, "2026-11-30")).toBe("isento");
    expect(prazoDe(null, false, "2026-11-30")).toBe("semData");
    expect(prazoDe("2026-11-29", false, "2026-11-30")).toBe("vencido");
    expect(prazoDe("2026-11-30", false, "2026-11-30")).toBe("breve");
    expect(prazoDe("2026-12-30", false, "2026-11-30")).toBe("breve");
    expect(prazoDe("2026-12-31", false, "2026-11-30")).toBe("ok");
  });
});

describe("o formulário do contrato", () => {
  const preenchido: CamposContrato = {
    ...CONTRATO_VAZIO, contratoInicio: "2025-01-01", contratoFim: "2028-12-31", contratoMeses: "48", kmContratados: "120000", manutencaoIncluida: true, cartaoUltimos4: "4321",
    viaVerdeId: "VV12345", gpsImei: "123456789012345", codigoAntigo: "F-12",
  };

  it("tudo vazio é válido (os dados do contrato são opcionais), e o preenchido certo também", () => {
    expect(validarContrato(CONTRATO_VAZIO)).toEqual({});
    expect(validarContrato(preenchido)).toEqual({});
  });

  it("o cartão aceita só 4 dígitos: o número completo, letras ou 3 dígitos são recusados, e o erro diz porquê sem repetir o número", () => {
    for (const mau of ["1234567890123456", "1234 5678 9012 3456", "123", "12a4", "12345"]) {
      const e = validarContrato({ ...CONTRATO_VAZIO, cartaoUltimos4: mau });
      expect(e.cartaoUltimos4, mau).toBe("ativos.via.val.cartao");
    }
    expect(validarContrato({ ...CONTRATO_VAZIO, cartaoUltimos4: "0042" })).toEqual({});
    expect(validarContrato({ ...CONTRATO_VAZIO, cartaoUltimos4: " 0042 " })).toEqual({});
  });

  it("o IMEI tem 15 dígitos, a Via Verde 4 a 40 letras ou algarismos, os km são inteiros maiores que zero e os meses vão de 1 a 120", () => {
    expect(validarContrato({ ...CONTRATO_VAZIO, gpsImei: "12345" }).gpsImei).toBe("ativos.via.val.imei");
    expect(validarContrato({ ...CONTRATO_VAZIO, gpsImei: "12345678901234a" }).gpsImei).toBe("ativos.via.val.imei");
    expect(validarContrato({ ...CONTRATO_VAZIO, viaVerdeId: "ab" }).viaVerdeId).toBe("ativos.via.val.viaVerde");
    expect(validarContrato({ ...CONTRATO_VAZIO, viaVerdeId: "VV 123 456" }).viaVerdeId).toBe("ativos.via.val.viaVerde");
    expect(validarContrato({ ...CONTRATO_VAZIO, viaVerdeId: "V".repeat(41) }).viaVerdeId).toBe("ativos.via.val.viaVerde");
    expect(validarContrato({ ...CONTRATO_VAZIO, kmContratados: "0" }).kmContratados).toBe("ativos.via.val.km");
    expect(validarContrato({ ...CONTRATO_VAZIO, kmContratados: "1,5" }).kmContratados).toBe("ativos.via.val.km");
    expect(validarContrato({ ...CONTRATO_VAZIO, kmContratados: "120 000" })).toEqual({});
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoMeses: "0" }).contratoMeses).toBe("ativos.via.val.meses");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoMeses: "121" }).contratoMeses).toBe("ativos.via.val.meses");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoMeses: "120" })).toEqual({});
  });

  it("as datas são reais e o fim vem depois do início", () => {
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoInicio: "2025-02-30" }).contratoInicio).toBe("ativos.via.val.data");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoInicio: "1999-12-31" }).contratoInicio).toBe("ativos.via.val.data");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoInicio: "2026-01-01", contratoFim: "2026-01-01" }).contratoFim).toBe("ativos.via.val.fim");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoInicio: "2026-01-01", contratoFim: "2025-12-31" }).contratoFim).toBe("ativos.via.val.fim");
    expect(validarContrato({ ...CONTRATO_VAZIO, contratoInicio: "2026-01-01", contratoFim: "2026-01-02" })).toEqual({});
  });

  it("o código antigo tem no máximo 40 caracteres, sem caracteres de controlo", () => {
    expect(validarContrato({ ...CONTRATO_VAZIO, codigoAntigo: "x".repeat(41) }).codigoAntigo).toBe("ativos.via.val.codigoAntigo");
    expect(validarContrato({ ...CONTRATO_VAZIO, codigoAntigo: "a\nb" }).codigoAntigo).toBe("ativos.via.val.codigoAntigo");
  });

  it("os campos a partir de uma viatura da base: números em texto, vazios onde é nulo", () => {
    const v = viaturasDaResposta({ viaturas: [{ ...BRUTA, cartao_combustivel_ultimos4: "4321", via_verde_id: "VV12345", gps_imei: "123456789012345" }], total: 1, pode_gerir: true }).viaturas[0] as ViaturaLista;
    expect(camposDoContrato(v)).toEqual({
      contratoInicio: "2025-01-01", contratoFim: "2028-12-31", contratoMeses: "48", kmContratados: "120000", manutencaoIncluida: true, seguroIncluido: false,
      cartaoUltimos4: "4321", viaVerdeId: "VV12345", gpsImei: "123456789012345", codigoAntigo: "F-12",
    });
    const sem = viaturasDaResposta({ viaturas: [{ id: "v2", matricula: "CC-22-DD", marca: "A", modelo: "B", estado: "active", km_atuais: 0 }], total: 1 }).viaturas[0];
    expect(camposDoContrato(sem)).toEqual(CONTRATO_VAZIO);
  });

  it("os argumentos: ao registar vão só os preenchidos; ao editar só o que mudou (apagar vai a null); sem gerir nunca vão o cartão, a Via Verde nem o GPS", () => {
    expect(argumentosDoContrato(preenchido, null)).toEqual({
      contrato_inicio: "2025-01-01", contrato_fim: "2028-12-31", contrato_meses: 48, km_contratados: 120000, manutencao_incluida: true, cartao_combustivel_ultimos4: "4321",
      via_verde_id: "VV12345", gps_imei: "123456789012345", codigo_antigo: "F-12",
    });
    expect(argumentosDoContrato(preenchido, preenchido)).toEqual({});
    expect(argumentosDoContrato({ ...preenchido, kmContratados: "150 000", cartaoUltimos4: "", seguroIncluido: true }, preenchido)).toEqual({ km_contratados: 150000, cartao_combustivel_ultimos4: null, seguro_incluido: true });
    expect(argumentosDoContrato({ ...preenchido, contratoMeses: "" }, preenchido)).toEqual({ contrato_meses: null });
  });

  it("a base é que decide quem pode gravar o cartão, a Via Verde e o GPS: sem a permissão eles não vão (o formulário nem os mostra)", () => {
    const so = argumentosDoContrato({ ...preenchido, cartaoUltimos4: "9999", viaVerdeId: "OUTRO1", gpsImei: "999999999999999" }, preenchido, { podeGerir: false });
    expect(so).toEqual({});
    expect(Object.keys(argumentosDoContrato(preenchido, null, { podeGerir: false })).join(",")).not.toMatch(/cartao|via_verde|gps/);
  });
});

describe("erros da base (ATV81 a ATV83)", () => {
  it("o campo de um ATV82 vem da chave que abre o motivo", () => {
    expect(campoDoErroViatura(erro("ATV82", "cartao_combustivel_ultimos4: guarde só os últimos 4 dígitos."))).toBe("cartaoUltimos4");
    expect(campoDoErroViatura(erro("ATV82", "gps_imei: 15 dígitos."))).toBe("gpsImei");
    expect(campoDoErroViatura(erro("ATV82", "contrato_fim: tem de ser depois do início."))).toBe("contratoFim");
    expect(campoDoErroViatura(erro("ATV82", "km_contratados: maior que zero."))).toBe("kmContratados");
    expect(campoDoErroViatura(erro("ATV82", "chave_que_nao_existe: x"))).toBeNull();
    expect(campoDoErroViatura(erro("ATV81", "Viatura não encontrada."))).toBeNull();
    expect(campoDoErroViatura(erro("ATV83", "contrato_fim: x"))).toBeNull();
  });

  it("o motivo (pt-PT, sem a chave) só nos ATV82 e ATV83; nulo sem DETAIL", () => {
    expect(motivoDaViatura(erro("ATV82", "gps_imei: o IMEI tem 15 dígitos."))).toBe("o IMEI tem 15 dígitos.");
    expect(motivoDaViatura(erro("ATV83", "A empresa não é do mesmo grupo."))).toBe("A empresa não é do mesmo grupo.");
    expect(motivoDaViatura(erro("ATV82"))).toBeNull();
    expect(motivoDaViatura(erro("ATV81", "Viatura não encontrada."))).toBeNull();
  });

  it("o campo de um ATV83 vem da chave que abre o motivo (empresa, desde, ate, nota); sem chave, ou noutro código, nenhum", () => {
    expect(campoDoErroCedencia(erro("ATV83", "empresa: A empresa utilizadora não é do mesmo grupo."))).toBe("empresa");
    expect(campoDoErroCedencia(erro("ATV83", "desde: Uma cedência começa hoje ou antes."))).toBe("desde");
    expect(campoDoErroCedencia(erro("ATV83", "ate: A data de fim não pode ser anterior ao início."))).toBe("ate");
    expect(campoDoErroCedencia(erro("ATV83", "nota: A nota tem no máximo 500 caracteres, sem caracteres de controlo."))).toBe("nota");
    expect(campoDoErroCedencia(erro("ATV83", "Cedência não encontrada."))).toBeNull();
    expect(campoDoErroCedencia(erro("ATV83", "Uma cedência só se termina: a empresa, o alvo e o início não se mudam."))).toBeNull();
    expect(campoDoErroCedencia(erro("ATV83", "chave_que_nao_existe: x"))).toBeNull();
    expect(campoDoErroCedencia(erro("ATV82", "desde: x"))).toBeNull();
    expect(campoDoErroCedencia(erro("ATV83"))).toBeNull();
  });
});

describe("os motivos da base, traduzidos (chaveDoMotivo)", () => {
  it("cada motivo conhecido de um ATV83 tem a sua chave, com ou sem a chave de campo à frente", () => {
    expect(chaveDoMotivo(erro("ATV83", "Já está cedida nessas datas."))).toEqual({ chave: "ativos.via.motivo.sobreposicao" });
    expect(chaveDoMotivo(erro("ATV83", "desde: Já está cedida nessas datas."))).toEqual({ chave: "ativos.via.motivo.sobreposicao" });
    expect(chaveDoMotivo(erro("ATV83", "empresa: A empresa utilizadora não é do mesmo grupo."))).toEqual({ chave: "ativos.via.motivo.foraDoGrupo" });
    expect(chaveDoMotivo(erro("ATV83", "empresa: A empresa utilizadora tem de ser outra empresa."))).toEqual({ chave: "ativos.via.motivo.mesmaEmpresa" });
    expect(chaveDoMotivo(erro("ATV83", "desde: Uma cedência começa hoje ou antes."))).toEqual({ chave: "ativos.via.motivo.desdeFuturo" });
    expect(chaveDoMotivo(erro("ATV83", "desde: A data de início está fora do intervalo permitido."))).toEqual({ chave: "ativos.via.motivo.desdeIntervalo" });
    expect(chaveDoMotivo(erro("ATV83", "ate: A data de fim não pode ser anterior ao início."))).toEqual({ chave: "ativos.via.motivo.ateAntes" });
    expect(chaveDoMotivo(erro("ATV83", "nota: A nota tem no máximo 500 caracteres, sem caracteres de controlo."))).toEqual({ chave: "ativos.via.motivo.nota" });
    expect(chaveDoMotivo(erro("ATV83", "Esta cedência já terminou."))).toEqual({ chave: "ativos.via.motivo.cedenciaTerminada" });
    expect(chaveDoMotivo(erro("ATV83", "ate: A cedência não pode terminar antes de ter começado."))).toEqual({ chave: "ativos.via.motivo.terminarAntes" });
    expect(chaveDoMotivo(erro("ATV83", "ate: A nova data de fim não pode ser depois da atual."))).toEqual({ chave: "ativos.via.motivo.terminarDepois" });
    expect(chaveDoMotivo(erro("ATV83", "Cedência não encontrada."))).toEqual({ chave: "ativos.via.motivo.cedenciaNaoEncontrada" });
  });

  it("os motivos do ATV82 (as chaves do contrato e os genéricos que o ATV60 traz) também se traduzem, com os números como parâmetros", () => {
    expect(chaveDoMotivo(erro("ATV82", "gps_imei: o IMEI tem 15 dígitos."))).toEqual({ chave: "ativos.via.motivo.imei" });
    expect(chaveDoMotivo(erro("ATV82", "contrato_fim: o fim do contrato tem de ser depois do início."))).toEqual({ chave: "ativos.via.motivo.contratoFim" });
    expect(chaveDoMotivo(erro("ATV82", "cartao_combustivel_ultimos4: guarde só os últimos 4 dígitos, nunca o número completo."))).toEqual({ chave: "ativos.via.motivo.cartao" });
    expect(chaveDoMotivo(erro("ATV82", "km_contratados: inteiro entre 1 e 5000000."))).toEqual({ chave: "ativos.via.motivo.inteiroEntre", params: { min: "1", max: "5000000" } });
    expect(chaveDoMotivo(erro("ATV82", "codigo_antigo: no máximo 40 caracteres, sem caracteres de controlo."))).toEqual({ chave: "ativos.via.motivo.textoMax", params: { n: "40" } });
    expect(chaveDoMotivo(erro("ATV82", "contrato_inicio: data AAAA-MM-DD."))).toEqual({ chave: "ativos.via.motivo.dataFormato" });
    expect(chaveDoMotivo(erro("ATV82", "manutencao_incluida: sim ou não."))).toEqual({ chave: "ativos.via.motivo.simNao" });
  });

  it("um motivo desconhecido, outro código ou nenhum DETAIL não têm chave (o ecrã cai no texto geral do código)", () => {
    expect(chaveDoMotivo(erro("ATV83", "Um motivo que a base inventou depois."))).toBeNull();
    expect(chaveDoMotivo(erro("ATV81", "Viatura não encontrada."))).toBeNull();
    expect(chaveDoMotivo(erro("ATV83"))).toBeNull();
  });
});
