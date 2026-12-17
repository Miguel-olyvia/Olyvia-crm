// BMG-Services (20270166300000): as regras puras dos campos de detalhe da ocorrência — limites dos CHECKs, data de deteção, o que
// se envia ao criar (só o preenchido) e ao editar (só o que mudou; o contacto não alterado nunca vai).
import { describe, expect, it } from "vitest";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { camposDetalhe, dadosDetalheCriar, dadosDetalheEditar, localParaIso, paraLocal, validarDetalhe, type CamposDetalhe } from "./detalhe";

const AGORA = new Date(2026, 11, 17, 10, 0).getTime();
const vazio = (): CamposDetalhe => camposDetalhe();

describe("validarDetalhe", () => {
  it("limites dos CHECKs (nome 120, fração 40, contacto 120 sem espaços nas pontas; notas 500)", () => {
    const ok = { ...vazio(), reportado_por_nome: ` ${"a".repeat(120)} `, reportado_por_fracao: "b".repeat(40), reportado_por_contacto: "c".repeat(120), acesso_notas: "d".repeat(500) };
    expect(validarDetalhe(ok, AGORA, AGORA)).toEqual({});
    const mau = { ...vazio(), reportado_por_nome: "a".repeat(121), reportado_por_fracao: "b".repeat(41), reportado_por_contacto: "c".repeat(121), acesso_notas: "d".repeat(501) };
    expect(Object.keys(validarDetalhe(mau, AGORA, AGORA)).sort()).toEqual(["acesso_notas", "reportado_por_contacto", "reportado_por_fracao", "reportado_por_nome"]);
  });

  it("deteção: não no futuro, não depois do registo, no máximo um ano antes", () => {
    const c = (v: string) => ({ ...vazio(), detetada_em: v });
    expect(validarDetalhe(c("2026-12-17T10:00"), AGORA, AGORA)).toEqual({});
    expect(validarDetalhe(c("2026-12-17T10:01"), AGORA, AGORA).detetada_em).toBe("Não pode ser no futuro.");
    const registo = new Date(2026, 11, 16, 8, 0).getTime();
    expect(validarDetalhe(c("2026-12-16T09:00"), registo, AGORA).detetada_em).toBe("Não pode ser depois do registo da ocorrência.");
    expect(validarDetalhe(c("2025-12-16T08:00"), registo, AGORA)).toEqual({});
    expect(validarDetalhe(c("2025-12-16T07:59"), registo, AGORA).detetada_em).toBe("No máximo um ano antes do registo da ocorrência.");
    expect(validarDetalhe(c("lixo"), AGORA, AGORA).detetada_em).toBe("Data e hora inválidas.");
  });
});

describe("dados a enviar", () => {
  it("datetime-local ↔ ISO na hora local", () => {
    const iso = new Date(2026, 11, 17, 7, 30, 59).toISOString();
    expect(paraLocal(iso)).toBe("2026-12-17T07:30");
    expect(localParaIso("2026-12-17T07:30")).toBe(new Date(2026, 11, 17, 7, 30).toISOString());
    expect(localParaIso("")).toBeNull();
    expect(paraLocal(null)).toBe("");
  });

  it("criar: só o preenchido (texto aparado, booleanos só ligados)", () => {
    expect(dadosDetalheCriar(vazio())).toEqual({});
    expect(dadosDetalheCriar({ ...vazio(), reportado_por_nome: "  Ana ", categoria: "avac", edificio_parado: true, acesso_notas: "   " }))
      .toEqual({ reportado_por_nome: "Ana", categoria: "avac", edificio_parado: true });
  });

  it("editar: só as chaves que mudaram; o contacto não alterado não vai; limpar envia null", () => {
    const o = {
      reportado_por_nome: "Porteiro", reportado_por_fracao: null, reportado_por_contacto: "213000000", detetada_em: new Date(2026, 11, 17, 7, 15, 30).toISOString(),
      categoria: "elevador", afeta_residentes: true, risco_seguranca: false, edificio_parado: false, acesso: "livre", acesso_notas: null,
    } as unknown as OcorrenciaResumo;
    const ini = camposDetalhe(o);
    expect(dadosDetalheEditar(ini, { ...ini })).toEqual({});
    // espaços à volta não contam como mudança
    expect(dadosDetalheEditar(ini, { ...ini, reportado_por_nome: " Porteiro " })).toEqual({});
    const d = dadosDetalheEditar(ini, { ...ini, categoria: "", reportado_por_nome: "", afeta_residentes: false, detetada_em: "" });
    expect(d).toEqual({ categoria: null, reportado_por_nome: null, afeta_residentes: false, detetada_em: null });
    expect(d).not.toHaveProperty("reportado_por_contacto");
    expect(dadosDetalheEditar(ini, { ...ini, reportado_por_contacto: "" })).toEqual({ reportado_por_contacto: null });

    // contacto escondido (veio null): nada a enviar enquanto não for escrito
    const semContacto = camposDetalhe({ ...o, reportado_por_contacto: null });
    expect(dadosDetalheEditar(semContacto, { ...semContacto, acesso: "chave_portaria" })).toEqual({ acesso: "chave_portaria" });
  });
});
