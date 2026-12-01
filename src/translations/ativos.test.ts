// Os textos do módulo «Ativos»: pt e en têm as mesmas chaves, e nenhuma chave escrita no código (literal) falta. As mortas (que nada usa) saíram.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ativosTranslations } from "./ativos";
import { ativosCamposTranslations } from "./ativosCampos";
import { ativosLicencasTranslations } from "./ativosLicencas";
import { ativosLinhasTranslations } from "./ativosLinhas";
import { ativosAnexosTranslations } from "./ativosAnexos";
import { ativosPatrimonioTranslations } from "./ativosPatrimonio";
import { ativosViaturasTranslations } from "./ativosViaturas";
import { ativosAlertasTranslations } from "./ativosAlertas";
import { ativosMinhaAreaTranslations } from "./ativosMinhaArea";

const SRC = join(__dirname, "..");
const PERMISSOES_DO_PATRIMONIO = new Set(["ativos.custos.view", "ativos.licencas.view", "ativos.licencas.edit", "ativos.linhas.view", "ativos.linhas.edit", "ativos.campos.config"]);
const PASTAS = ["components/ativos", "pages/ativos", "hooks/ativos", "components/sidebar"];

function ficheiros(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return ficheiros(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

describe("traduções de ativos", () => {
  it("pt e en têm exatamente as mesmas chaves", () => {
    expect(Object.keys(ativosTranslations.en).sort()).toEqual(Object.keys(ativosTranslations.pt).sort());
  });

  it("os textos do património (P1: custos e permissões) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as do módulo", () => {
    expect(Object.keys(ativosPatrimonioTranslations.en).sort()).toEqual(Object.keys(ativosPatrimonioTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosPatrimonioTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida`).toBe(false);
      }
    }
  });

  it("os textos das licenças (P4) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as do módulo nem as do património", () => {
    expect(Object.keys(ativosLicencasTranslations.en).sort()).toEqual(Object.keys(ativosLicencasTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosLicencasTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida em ativos`).toBe(false);
        expect(k in ativosPatrimonioTranslations[lingua], `${lingua} ${k} repetida no património`).toBe(false);
      }
    }
  });

  it("os textos das linhas de comunicações (P5) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as dos outros módulos", () => {
    expect(Object.keys(ativosLinhasTranslations.en).sort()).toEqual(Object.keys(ativosLinhasTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosLinhasTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida em ativos`).toBe(false);
        expect(k in ativosPatrimonioTranslations[lingua], `${lingua} ${k} repetida no património`).toBe(false);
        expect(k in ativosLicencasTranslations[lingua], `${lingua} ${k} repetida nas licenças`).toBe(false);
        expect(k in ativosCamposTranslations[lingua], `${lingua} ${k} repetida nos campos por tipo`).toBe(false);
      }
    }
  });

  it("os textos dos documentos e das fotos (P6) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as dos outros módulos", () => {
    expect(Object.keys(ativosAnexosTranslations.en).sort()).toEqual(Object.keys(ativosAnexosTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosAnexosTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida em ativos`).toBe(false);
        expect(k in ativosPatrimonioTranslations[lingua], `${lingua} ${k} repetida no património`).toBe(false);
        expect(k in ativosLicencasTranslations[lingua], `${lingua} ${k} repetida nas licenças`).toBe(false);
        expect(k in ativosLinhasTranslations[lingua], `${lingua} ${k} repetida nas linhas`).toBe(false);
        expect(k in ativosCamposTranslations[lingua], `${lingua} ${k} repetida nos campos por tipo`).toBe(false);
      }
    }
  });

  it("os textos dos campos por tipo (P3b) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as dos outros módulos", () => {
    expect(Object.keys(ativosCamposTranslations.en).sort()).toEqual(Object.keys(ativosCamposTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosCamposTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida em ativos`).toBe(false);
        expect(k in ativosPatrimonioTranslations[lingua], `${lingua} ${k} repetida no património`).toBe(false);
        expect(k in ativosLicencasTranslations[lingua], `${lingua} ${k} repetida nas licenças`).toBe(false);
        expect(k in ativosLinhasTranslations[lingua], `${lingua} ${k} repetida nas linhas`).toBe(false);
      }
    }
  });

  it("os textos das viaturas (P7) têm pt e en com as mesmas chaves, nenhum vazio, e não repetem as dos outros módulos", () => {
    expect(Object.keys(ativosViaturasTranslations.en).sort()).toEqual(Object.keys(ativosViaturasTranslations.pt).sort());
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosViaturasTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k in ativosTranslations[lingua], `${lingua} ${k} repetida em ativos`).toBe(false);
        expect(k in ativosPatrimonioTranslations[lingua], `${lingua} ${k} repetida no património`).toBe(false);
        expect(k in ativosLicencasTranslations[lingua], `${lingua} ${k} repetida nas licenças`).toBe(false);
        expect(k in ativosLinhasTranslations[lingua], `${lingua} ${k} repetida nas linhas`).toBe(false);
        expect(k in ativosAnexosTranslations[lingua], `${lingua} ${k} repetida nos documentos`).toBe(false);
        expect(k in ativosCamposTranslations[lingua], `${lingua} ${k} repetida nos campos por tipo`).toBe(false);
      }
    }
  });

  it("os textos das viaturas dizem o essencial: o cartão só com 4 dígitos e nunca o número completo, e que a viatura se edita na Frota", () => {
    const pt = ativosViaturasTranslations.pt;
    expect(pt["ativos.via.val.cartao"]).toMatch(/4 dígitos/);
    expect(pt["ativos.via.val.cartao"]).toMatch(/nunca o número completo/);
    expect(pt["ativos.via.campo.cartaoAjuda"]).toMatch(/nunca se guarda/);
    expect(pt["ativos.via.sub"]).toMatch(/Frota/);
    for (const k of ["ativos.erro.ATV81", "ativos.erro.ATV82", "ativos.erro.ATV83"]) expect(pt[k], k).toBeTruthy();
  });

  it("nenhum texto está vazio", () => {
    for (const lingua of ["pt", "en"] as const) for (const [k, v] of Object.entries(ativosTranslations[lingua])) expect(v.trim(), `${lingua} ${k}`).not.toBe("");
  });

  it("cada chave «ativos.*» escrita por extenso no código existe (um erro de escrita mostraria a chave crua no ecrã)", () => {
    const usadas = new Set<string>();
    for (const pasta of PASTAS) {
      for (const f of ficheiros(join(SRC, pasta))) {
        for (const m of readFileSync(f, "utf8").matchAll(/["'`](ativos\.[A-Za-z0-9_.]+|sidebar\.ativos)["'`]/g)) usadas.add(m[1]);
      }
    }
    const chaves = new Set([...Object.keys(ativosTranslations.pt), ...Object.keys(ativosPatrimonioTranslations.pt), ...Object.keys(ativosLicencasTranslations.pt), ...Object.keys(ativosLinhasTranslations.pt), ...Object.keys(ativosAnexosTranslations.pt), ...Object.keys(ativosCamposTranslations.pt), ...Object.keys(ativosViaturasTranslations.pt), ...Object.keys(ativosAlertasTranslations.pt), ...Object.keys(ativosMinhaAreaTranslations.pt)]);
    // Prefixos com ${...} (tipos, estados, motivos, erros ATVnn) não se resolvem aqui: só as chaves completas.
    // `ativos.view` e `ativos.edit` são os códigos das permissões, não textos.
    const emFalta = [...usadas].filter((k) => !chaves.has(k) && !k.endsWith(".") && k !== "ativos.view" && k !== "ativos.edit" && !PERMISSOES_DO_PATRIMONIO.has(k));
    expect(emFalta).toEqual([]);
  });

  it("os textos dinâmicos existem para todos os valores possíveis (tipos, estados, motivos, erros)", () => {
    const pt = ativosTranslations.pt;
    const tem = (k: string) => expect(pt[k], k).toBeTruthy();
    for (const g of ["servico", "estrutura", "pessoa"]) { tem(`ativos.grupo.${g}`); tem(`ativos.grupo.${g}.curto`); tem(`ativos.vazio.titulo.${g}`); tem(`ativos.vazio.corpo.${g}`); }
    for (const x of ["telemovel", "portatil", "viatura", "fardamento", "ferramentas", "outro"]) tem(`ativos.tipo.pessoa.${x}`);
    for (const x of ["instalacoes", "mobiliario", "eletronica", "outro"]) tem(`ativos.tipo.estrutura.${x}`);
    for (const x of ["abatido", "vendido", "perdido", "outro"]) tem(`ativos.desativar.motivo.${x}`);
    for (const x of ["emUso", "desativado", "semEquipamento", "semPessoa"]) tem(`ativos.estado.${x}`);
    for (const x of ["ativos", "desativados", "todos"]) tem(`ativos.filtro.estado.${x}`);
    for (const x of ["comprado", "alugado"]) { tem(`ativos.forma.${x}`); tem(`ativos.forma.${x}.desc`); }
    for (const x of ["pagamento", "catalogo", "manual"]) { tem(`ativos.vida.origem.${x}`); tem(`ativos.vida.origem.${x}.desc`); }
    for (const x of ["alugadoSemFimDevolvido", "aluguerTerminadoEntregue"]) tem(`ativos.aviso.${x}`);
    for (let n = 2; n <= 37; n += 1) tem(`ativos.erro.ATV${String(n).padStart(2, "0")}`);
    for (const x of ["porUso", "semVida", "semPerda", "perdePouco", "perdePorMes", "aindaNaoComeca", "completa", "desativada"]) tem(`ativos.frase.${x}`);
  });
});
