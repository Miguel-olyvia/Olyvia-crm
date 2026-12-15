import { describe, expect, it } from "vitest";
import { HREF_FILA_DESVIOS } from "@/components/rh-exemplo/processamento/AvisosDeDesvios";
import { HREF_FILA_HORAS_EXTRA } from "@/components/rh-exemplo/processamento/AvisosDeHorasExtra";
import { CAMINHOS_RH, ehPaginaDeGestaoRh, ligacaoPermitida } from "./rotas";

describe("rotas do Assistente do RH", () => {
  it.each([
    "/rh-exemplo/pessoas",
    "/rh-exemplo/pessoas/",
    "/rh-exemplo/pessoas/0b6e4c1a-1111-2222-3333-444455556666",
    "/rh-exemplo/assiduidade-e-ausencias",
    "/rh-exemplo/organizacao",
    "/rh-exemplo/documentos/modelos",
    "/rh-exemplo/processamento-salarial",
    "/rh-exemplo/custos",
    "/rh-exemplo/admissao",
    "/rh-exemplo/admissao/configuracao",
    "/rh-exemplo/contratos/configuracao",
    "/rh-exemplo/denuncias",
    "/rh-exemplo/centros",
  ])("aparece na página de gestão %s", (p) => expect(ehPaginaDeGestaoRh(p)).toBe(true));

  it.each([
    "/rh-exemplo/ausencias",
    "/rh-exemplo/assiduidade",
    "/rh-exemplo/documentos",
    "/rh-exemplo/meus-equipamentos",
    "/rh-exemplo/minhas-denuncias",
    "/rh-exemplo/minha-area",
    "/rh-exemplo/minhas-horas-extra",
    "/rh-exemplo/portal-colaborador/abc123",
    "/rh-exemplo/admissao/token-do-convite",
    "/rh-exemplo/denunciar",
    "/rh",
    "/negocios",
    "/",
  ])("não aparece em %s", (p) => expect(ehPaginaDeGestaoRh(p)).toBe(false));

  it("aceita só ligações internas /rh-exemplo/ (nunca externas, javascript: ou o portal público)", () => {
    expect(ligacaoPermitida("/rh-exemplo/pessoas?tab=contratos")).toBe("/rh-exemplo/pessoas?tab=contratos");
    expect(ligacaoPermitida("/rh-exemplo/pessoas/abc-1?aba=contratos")).toBe("/rh-exemplo/pessoas/abc-1?aba=contratos");
    expect(ligacaoPermitida("/rh-exemplo/ausencias")).toBe("/rh-exemplo/ausencias");
    expect(ligacaoPermitida("https://exemplo.com/rh-exemplo/pessoas")).toBeNull();
    expect(ligacaoPermitida("javascript:alert(1)")).toBeNull();
    expect(ligacaoPermitida("//evil.com/rh-exemplo/")).toBeNull();
    expect(ligacaoPermitida("/rh-exemplo/portal-colaborador/tok")).toBeNull();
    expect(ligacaoPermitida("/rh-exemplo/admissao/tok")).toBeNull();
    expect(ligacaoPermitida("/rh-exemplo/pessoas?tab=<script>")).toBeNull();
    expect(ligacaoPermitida("/negocios")).toBeNull();
  });

  it("os caminhos das filas são os dos avisos do Processamento", () => {
    expect(CAMINHOS_RH.filaHorasExtra).toBe(HREF_FILA_HORAS_EXTRA);
    expect(CAMINHOS_RH.filaDesvios).toBe(HREF_FILA_DESVIOS);
    for (const c of Object.values(CAMINHOS_RH)) {
      const href = typeof c === "function" ? c("id-1") : c;
      expect(ligacaoPermitida(href)).toBe(href);
    }
  });
});
