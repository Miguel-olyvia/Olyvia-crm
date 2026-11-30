// P1 do plano dos Ativos: as permissões novas do património (migration 20270132100000). ativos.custos.view tem ecrã (a lista e os totais
// dependem dela, e registar/editar exigem-na na base), por isso entra no editor de papéis, no grupo Ativos e a depender de ativos.view;
// sem isto um papel de organização com ativos.view e ativos.edit nunca a poderia receber e ficaria sem registar nem editar.
// licenças e linhas ainda não têm ecrã (partes 4 e 5): ficam escondidas até lá.
import { describe, expect, it } from "vitest";
import { DEPENDE_DE, dependenciasDe } from "./dependenciasPermissoes";
import { agruparPorMenu } from "./gruposPermissoes";
import { CODIGOS_EM_USO, CODIGOS_ESCONDIDOS, PERMISSOES_EM_USO, PERMISSOES_ESCONDIDAS } from "./permissoesEmUso";
import type { Permissao } from "./tipos";

const permissao = (codigo: string, categoria: string): Permissao => ({ codigo, categoria, nome: codigo, perigosa: false, comAmbito: false });
const emUso: Permissao[] = Object.entries(PERMISSOES_EM_USO).flatMap(([categoria, codigos]) => codigos.map((c) => permissao(c, categoria)));

const SEM_ECRA = ["ativos.licencas.view", "ativos.licencas.edit", "ativos.linhas.view", "ativos.linhas.edit"];

describe("permissões dos Ativos no editor de papéis", () => {
  it("ativos.custos.view está em uso, no grupo Ativos, ao lado de ativos.view e ativos.edit", () => {
    expect(CODIGOS_EM_USO).toContain("ativos.custos.view");
    expect(CODIGOS_ESCONDIDOS).not.toContain("ativos.custos.view");
    const grupo = agruparPorMenu(emUso).find((g) => g.rotulo === "Ativos");
    expect(grupo?.permissoes.map((p) => p.codigo).sort()).toEqual(["ativos.custos.view", "ativos.edit", "ativos.view"]);
  });

  it("ativos.custos.view depende de ativos.view (só se marca com ela, e tirar ativos.view tira-a)", () => {
    expect(dependenciasDe("ativos.custos.view")).toEqual(["ativos.view"]);
    expect(DEPENDE_DE["ativos.custos.view"]).toEqual(["ativos.view"]);
  });

  it("licenças e linhas ainda não têm ecrã: estão escondidas, fora do editor", () => {
    SEM_ECRA.forEach((c) => {
      expect(CODIGOS_ESCONDIDOS, c).toContain(c);
      expect(CODIGOS_EM_USO, c).not.toContain(c);
    });
    expect(PERMISSOES_ESCONDIDAS.assets).toEqual(expect.arrayContaining(SEM_ECRA));
    const doEditor = agruparPorMenu(emUso).flatMap((g) => g.permissoes.map((p) => p.codigo));
    SEM_ECRA.forEach((c) => expect(doEditor, c).not.toContain(c));
  });
});
