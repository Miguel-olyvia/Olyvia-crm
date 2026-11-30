// P6: o que o ecrã sabe dos documentos e das fotos de um ativo, de uma licença ou de uma linha. A leitura da base é tolerante (uma base antiga não manda a chave),
// as faturas e os contratos só se oferecem a quem vê custos, e a recusa local de um ficheiro usa os mesmos limites da Edge Function (15 MB; pdf, jpeg, png e webp).
import { describe, expect, it } from "vitest";
import { ativosAnexosTranslations } from "@/translations/ativosAnexos";
import { chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";
import { licencaLidaDaResposta } from "./licencas";
import { linhaLidaDaResposta } from "./linhas";
import { ativoLidoDaResposta } from "./tipos";
import {
  TAMANHO_MAXIMO_ANEXO, TIPOS_ANEXO, anexosDaResposta, formatarDataAnexo, formatarTamanho, participacaoDaResposta, tiposDisponiveis, validarFicheiroAnexo,
} from "./anexos";

describe("anexosDaResposta", () => {
  it("sem a chave (base antiga) é null: o ecrã não promete o que a base não deu", () => {
    expect(anexosDaResposta({})).toBeNull();
    expect(anexosDaResposta({ anexos: null })).toBeNull();
    expect(anexosDaResposta({ anexos: "x" })).toBeNull();
    expect(anexosDaResposta(null)).toBeNull();
    expect(anexosDaResposta(undefined)).toBeNull();
  });

  it("com a chave vazia é uma lista vazia", () => {
    expect(anexosDaResposta({ anexos: [] })).toEqual([]);
  });

  it("lê as linhas e deita fora as que não têm id, tipo conhecido ou nome", () => {
    const r = anexosDaResposta({
      anexos: [
        { id: "a", tipo: "fatura", nome_original: "f.pdf", mime: "application/pdf", tamanho: 2048, created_at: "2026-11-01T10:00:00Z" },
        { id: "b", tipo: "inventado", nome_original: "x.pdf", mime: "application/pdf", tamanho: 1, created_at: "2026-11-01T10:00:00Z" },
        { tipo: "foto", nome_original: "y.jpg" },
        { id: "c", tipo: "foto", nome_original: "" },
        "lixo",
      ],
    });
    expect(r).toEqual([{ id: "a", tipo: "fatura", nomeOriginal: "f.pdf", mime: "application/pdf", tamanho: 2048, criadoEm: "2026-11-01T10:00:00Z" }]);
  });

  it("nunca guarda um caminho, um bucket nem um hash que a base tenha mandado por engano", () => {
    const r = anexosDaResposta({ anexos: [{ id: "a", tipo: "foto", nome_original: "f.jpg", mime: "image/jpeg", tamanho: 1, created_at: "x", caminho: "o/a.jpg", bucket: "b", hash_sha256: "h" }] });
    expect(JSON.stringify(r)).not.toMatch(/caminho|bucket|hash/);
  });
});

describe("participacaoDaResposta", () => {
  it("lê a chave «tem_participacao» (um booleano que a base dá mesmo a quem não vê a pessoa); null quando a base não a mandou", () => {
    expect(participacaoDaResposta({ tem_participacao: true })).toBe(true);
    expect(participacaoDaResposta({ tem_participacao: false })).toBe(false);
    expect(participacaoDaResposta({})).toBeNull();
    expect(participacaoDaResposta({ tem_participacao: "sim" })).toBeNull();
    expect(participacaoDaResposta(null)).toBeNull();
  });

  it("não depende da lista: quem não vê o termo nem a participação na lista continua a saber que há uma participação válida", () => {
    expect(participacaoDaResposta({ anexos: [], tem_participacao: true })).toBe(true);
    expect(participacaoDaResposta({ anexos: [{ id: "a", tipo: "participacao", nome_original: "p.pdf" }], tem_participacao: false })).toBe(false);
  });
});

describe("tiposDisponiveis", () => {
  it("um ativo oferece os nove tipos a quem vê custos e esconde a fatura e o contrato a quem não vê", () => {
    expect(tiposDisponiveis("ativo", true)).toEqual([...TIPOS_ANEXO]);
    const sem = tiposDisponiveis("ativo", false);
    expect(sem).not.toContain("fatura");
    expect(sem).not.toContain("contrato");
    expect(sem).toContain("participacao");
  });

  it("uma licença e uma linha só têm fatura, contrato e outro (e sem custos só «outro»)", () => {
    expect(tiposDisponiveis("licenca", true)).toEqual(["fatura", "contrato", "outro"]);
    expect(tiposDisponiveis("linha", true)).toEqual(["fatura", "contrato", "outro"]);
    expect(tiposDisponiveis("licenca", false)).toEqual(["outro"]);
  });
});

describe("validarFicheiroAnexo", () => {
  const ficheiro = (extra: Partial<{ name: string; size: number; type: string }> = {}) => ({ name: "a.pdf", size: 1000, type: "application/pdf", ...extra });

  it("aceita pdf, jpeg, png e webp até 15 MB", () => {
    for (const type of ["application/pdf", "image/jpeg", "image/png", "image/webp"]) expect(validarFicheiroAnexo(ficheiro({ type }))).toBeNull();
    expect(validarFicheiroAnexo(ficheiro({ size: TAMANHO_MAXIMO_ANEXO }))).toBeNull();
    expect(TAMANHO_MAXIMO_ANEXO).toBe(15 * 1024 * 1024);
  });

  it("recusa o vazio, o grande e o formato que não é aceite", () => {
    expect(validarFicheiroAnexo(ficheiro({ size: 0 }))).toBe("anexo_vazio");
    expect(validarFicheiroAnexo(ficheiro({ size: TAMANHO_MAXIMO_ANEXO + 1 }))).toBe("anexo_demasiado_grande");
    expect(validarFicheiroAnexo(ficheiro({ type: "image/gif" }))).toBe("anexo_formato_invalido");
    expect(validarFicheiroAnexo(ficheiro({ type: "" }))).toBe("anexo_formato_invalido");
    expect(validarFicheiroAnexo(ficheiro({ type: "application/x-msdownload", name: "a.exe" }))).toBe("anexo_formato_invalido");
  });
});

describe("formatarTamanho", () => {
  it("escreve bytes, kilobytes e megabytes em português (vírgula decimal)", () => {
    expect(formatarTamanho(512, "pt")).toBe("512 B");
    expect(formatarTamanho(2048, "pt")).toBe("2 KB");
    expect(formatarTamanho(5 * 1024 * 1024, "pt")).toBe("5 MB");
    expect(formatarTamanho(1.5 * 1024 * 1024, "pt")).toBe("1,5 MB");
    expect(formatarTamanho(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });

  it("em inglês usa o ponto decimal", () => {
    expect(formatarTamanho(1.5 * 1024 * 1024, "en")).toBe("1.5 MB");
    expect(formatarTamanho(2048, "en")).toBe("2 KB");
  });

  it("o que arredondaria a 1024 KB passa a 1 MB", () => {
    expect(formatarTamanho(1047552, "pt")).toBe("1023 KB");
    expect(formatarTamanho(1048575, "pt")).toBe("1 MB");
    expect(formatarTamanho(1048575, "en")).toBe("1 MB");
  });
});

describe("formatarDataAnexo", () => {
  it("em português dd/mm/aaaa, em inglês o mês por extenso abreviado (sem ambiguidade entre dia e mês)", () => {
    expect(formatarDataAnexo("2026-11-02T10:00:00Z", "pt")).toBe("02/11/2026");
    expect(formatarDataAnexo("2026-11-02T10:00:00Z", "en")).toBe("2 Nov 2026");
  });

  it("uma data vazia ou inválida não escreve nada", () => {
    expect(formatarDataAnexo("", "pt")).toBe("");
    expect(formatarDataAnexo("lixo", "en")).toBe("");
  });
});

describe("ATV79 e ATV80", () => {
  const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

  it("são códigos conhecidos e a base responde-os como mensagem", () => {
    for (const n of [79, 80]) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
      expect(chaveDoErro(erro(`ATV${n}`))).toBe(`ativos.erro.ATV${n}`);
    }
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (const n of [79, 80]) expect(ativosAnexosTranslations[lingua][`ativos.erro.ATV${n}`], `${lingua} ATV${n}`).toBeTruthy();
    }
    expect(ativosAnexosTranslations.pt["ativos.erro.ATV80"]).toMatch(/participação/);
  });

  it("todos os textos dos anexos existem nas duas línguas, e cada código da Edge Function tem texto", () => {
    const pt = Object.keys(ativosAnexosTranslations.pt).sort();
    const en = Object.keys(ativosAnexosTranslations.en).sort();
    expect(en).toEqual(pt);
    for (const c of ["sem_permissao", "alvo_nao_encontrado", "anexo_nao_encontrado", "anexo_formato_invalido", "anexo_demasiado_grande", "anexo_vazio", "anexo_tipo_invalido", "anexo_invalido", "anexo_limite_alvo", "anexo_falha_envio", "anexo_falha_envio_tempo", "anexo_nao_carregado", "anexo_estado_invalido", "anexo_ativo_desativado", "demasiadas_tentativas", "erro_inesperado", "pedido_invalido"]) {
      expect(ativosAnexosTranslations.pt[`ativos.anexos.erro.${c}`], c).toBeTruthy();
    }
    for (const t of TIPOS_ANEXO) expect(ativosAnexosTranslations.pt[`ativos.anexos.tipo.${t}`], t).toBeTruthy();
  });
});

describe("as três leituras do detalhe trazem a chave «anexos» (ou nulo, se a base é antiga)", () => {
  const lista = [{ id: "a", tipo: "garantia", nome_original: "g.pdf", mime: "application/pdf", tamanho: 10, created_at: "2026-11-01T10:00:00Z" }];
  const ativo = { id: "a1", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa", codigo: "AT-1", data_compra: "2026-01-15", vida_meses: 12, forma_aquisicao: "comprado", estado: "ativo", ligado: false };

  it("rpc_ativo_ler", () => {
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [], anexos: lista })?.anexos).toEqual([{ id: "a", tipo: "garantia", nomeOriginal: "g.pdf", mime: "application/pdf", tamanho: 10, criadoEm: "2026-11-01T10:00:00Z" }]);
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [], anexos: [] })?.anexos).toEqual([]);
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [] })?.anexos).toBeNull();
  });

  it("rpc_ativo_ler traz também se há uma participação válida (null numa base antiga)", () => {
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [], anexos: [], tem_participacao: true })?.temParticipacao).toBe(true);
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [], anexos: [], tem_participacao: false })?.temParticipacao).toBe(false);
    expect(ativoLidoDaResposta({ ...ativo, ocupacoes: [] })?.temParticipacao).toBeNull();
  });

  it("rpc_licenca_ler", () => {
    const base = { id: "l1", produto: "X", modelo: "por_utilizador", periodicidade: "mensal", estado: "ativa" };
    expect(licencaLidaDaResposta({ ...base, anexos: lista })?.anexos?.map((a) => a.nomeOriginal)).toEqual(["g.pdf"]);
    expect(licencaLidaDaResposta(base)?.anexos).toBeNull();
  });

  it("rpc_linha_ler", () => {
    const base = { id: "n1", numero: "+351912345678", tipo: "voz", estado: "ativa" };
    expect(linhaLidaDaResposta({ ...base, anexos: lista })?.anexos?.map((a) => a.nomeOriginal)).toEqual(["g.pdf"]);
    expect(linhaLidaDaResposta(base)?.anexos).toBeNull();
  });
});
