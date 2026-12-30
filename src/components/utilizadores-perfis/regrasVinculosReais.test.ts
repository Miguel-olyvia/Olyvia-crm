// Que roles cada organização oferece num vínculo (como UserFormEnhanced): as dela e as da holding, nunca as eliminadas.
import { describe, expect, it } from "vitest";
import { copiarVinculos, desdobrarVinculos, haOrganizacaoLivre, mudarOrganizacoes, organizacoesLivres, rolesDaOrganizacao, rolesDoVinculo } from "./regrasVinculos";
import type { Organizacao, Role } from "./tipos";

const role = (id: string, organizacaoId: string | null, extra: Partial<Role> = {}): Role => ({
  id, codigo: id, nome: id, descricao: "", sistema: organizacaoId === null, podeAssinar: false, permissoes: ["a.view"], organizacaoId, ...extra,
});
const orgs: Organizacao[] = [{ id: "grupo", nome: "Grupo" }, { id: "empresa", nome: "Empresa", paiId: "grupo" }, { id: "outra", nome: "Outra" }];
const roles = [role("rg", "grupo"), role("re", "empresa"), role("ro", "outra"), role("sys", null), role("velha", "empresa", { eliminada: true })];
const editorTudo = { administradorSistema: true, codigos: [] as string[] };

describe("rolesDaOrganizacao", () => {
  it("devolve as da organização e as das ascendentes", () => {
    expect(rolesDaOrganizacao(roles, "empresa", orgs).map((r) => r.id).sort()).toEqual(["re", "rg"]);
    expect(rolesDaOrganizacao(roles, "grupo", orgs).map((r) => r.id)).toEqual(["rg"]);
  });
  it("sem organização escolhida não oferece nada; roles de sistema e eliminadas ficam de fora", () => {
    expect(rolesDaOrganizacao(roles, "", orgs)).toEqual([]);
    expect(rolesDaOrganizacao(roles, "empresa", orgs).map((r) => r.id)).not.toContain("sys");
    expect(rolesDaOrganizacao(roles, "empresa", orgs).map((r) => r.id)).not.toContain("velha");
  });
  it("o mesmo código na filial e na empresa acima aparece uma vez, com a da filial", () => {
    const iguais = [role("pg", "grupo", { codigo: "ponto" }), role("pe", "empresa", { codigo: "ponto" })];
    expect(rolesDaOrganizacao(iguais, "empresa", orgs).map((r) => r.id)).toEqual(["pe"]);
    expect(rolesDaOrganizacao(iguais, "grupo", orgs).map((r) => r.id)).toEqual(["pg"]);
  });
  it("uma hierarquia com ciclo não prende", () => {
    const ciclo: Organizacao[] = [{ id: "a", nome: "A", paiId: "b" }, { id: "b", nome: "B", paiId: "a" }];
    expect(rolesDaOrganizacao([role("ra", "a")], "a", ciclo)).toHaveLength(1);
  });
});

describe("rolesDoVinculo", () => {
  it("um super administrador global dá qualquer role da empresa, mas nunca a de super administrador", () => {
    const comSuper = [...roles, role("sa", "empresa", { codigo: "super_admin" })];
    const editor = { administradorSistema: false, adminGlobal: true, codigos: [] as string[] };
    expect(rolesDoVinculo(comSuper, { organizacaoId: "empresa", roleId: "" }, orgs, editor).map((r) => r.id).sort()).toEqual(["re", "rg"]);
    expect(rolesDoVinculo(comSuper, { organizacaoId: "empresa", roleId: "" }, orgs, { ...editor, adminGlobal: false })).toEqual([]);
  });
  it("aplica a regra do subconjunto de permissões de quem atribui", () => {
    const poucas = { administradorSistema: false, codigos: [] as string[] };
    expect(rolesDoVinculo(roles, { organizacaoId: "empresa", roleId: "" }, orgs, poucas)).toEqual([]);
    expect(rolesDoVinculo(roles, { organizacaoId: "empresa", roleId: "" }, orgs, { administradorSistema: false, codigos: ["a.view"] })).toHaveLength(2);
  });
  it("a role que o vínculo já tem aparece sempre, mesmo de sistema ou fora do que se pode atribuir", () => {
    const r = rolesDoVinculo(roles, { organizacaoId: "empresa", roleId: "sys" }, orgs, editorTudo);
    expect(r[0].id).toBe("sys");
    expect(r).toHaveLength(3);
  });
  it("nunca oferece super_admin para atribuir de novo", () => {
    const comSuper = [...roles, role("su", "empresa", { codigo: "super_admin" })];
    expect(rolesDoVinculo(comSuper, { organizacaoId: "empresa", roleId: "" }, orgs, editorTudo).map((r) => r.id)).not.toContain("su");
  });
});

describe("um vínculo com várias organizações", () => {
  const quatro: Organizacao[] = [{ id: "mae", nome: "Mãe" }, { id: "f1", nome: "Filha 1", paiId: "mae" }, { id: "f2", nome: "Filha 2", paiId: "mae" }, { id: "fora", nome: "Fora" }];
  const rs = [role("tec", "mae", { codigo: "tecnico" }), role("gm", "mae", { codigo: "gestor" }), role("gf2", "f2", { codigo: "gestor" }), role("so1", "f1", { codigo: "so1" }), role("tx", "fora", { codigo: "tecnico" })];
  const novo = (ids: string[], roleId = "") => ({ organizacaoId: ids[0] ?? "", outrasOrganizacoes: ids.slice(1), roleId, ativo: true, ambitos: {} });

  it("só oferece as roles que existem em todas", () => {
    expect(rolesDoVinculo(rs, novo(["f1"]), quatro, editorTudo).map((r) => r.id).sort()).toEqual(["gm", "so1", "tec"]);
    expect(rolesDoVinculo(rs, novo(["f1", "f2"]), quatro, editorTudo).map((r) => r.id).sort()).toEqual(["gm", "tec"]);
    expect(rolesDoVinculo(rs, novo(["f1", "f2", "fora"]), quatro, editorTudo).map((r) => r.id)).toEqual(["tec"]);
  });
  it("não oferece uma role que quem edita não pode dar numa das organizações", () => {
    const perigosa = [role("a1", "f1", { codigo: "x", permissoes: ["a.view"] }), role("a2", "f2", { codigo: "x", permissoes: ["a.view", "a.delete"] })];
    const editor = { administradorSistema: false, codigos: ["a.view"] };
    expect(rolesDoVinculo(perigosa, novo(["f1"]), quatro, editor)).toHaveLength(1);
    expect(rolesDoVinculo(perigosa, novo(["f1", "f2"]), quatro, editor)).toEqual([]);
  });
  it("grava um vínculo por organização, cada um com a role dela", () => {
    expect(desdobrarVinculos([novo(["f1", "f2", "fora"], "tec"), novo(["mae"], "gm")], rs, quatro).map((v) => [v.organizacaoId, v.roleId])).toEqual([["f1", "tec"], ["f2", "tec"], ["fora", "tx"], ["mae", "gm"]]);
    expect(desdobrarVinculos([novo(["f1", "f2"], "gm")], rs, quatro).map((v) => v.roleId)).toEqual(["gm", "gf2"]);
    expect(desdobrarVinculos([novo(["f1"], "tec")], rs, quatro)[0]).not.toHaveProperty("outrasOrganizacoes");
  });
  it("um vínculo já gravado segue igual, com o id e os âmbitos", () => {
    const gravado = { organizacaoId: "f1", roleId: "tec", ativo: true, ambitos: { "a.view": "TEAM" as const }, membershipId: "m1" };
    expect(desdobrarVinculos([gravado], rs, quatro)).toEqual([gravado]);
  });
  it("ao mudar as organizações a role fica se ainda valer em todas, senão limpa-se", () => {
    expect(mudarOrganizacoes(novo(["f1"], "tec"), ["f1", "f2"], rs, quatro, editorTudo)).toMatchObject({ organizacaoId: "f1", outrasOrganizacoes: ["f2"], roleId: "tec" });
    expect(mudarOrganizacoes(novo(["f1"], "so1"), ["f1", "f2"], rs, quatro, editorTudo).roleId).toBe("");
    expect(mudarOrganizacoes(novo(["f1", "f2"], "gm"), ["f2"], rs, quatro, editorTudo).roleId).toBe("gf2");
    expect(mudarOrganizacoes(novo(["f1"], "tec"), [], rs, quatro, editorTudo)).toMatchObject({ organizacaoId: "", roleId: "" });
  });
  it("as organizações já usadas noutro cartão não se repetem", () => {
    const dois = [novo(["f1", "f2"], "tec"), novo([])];
    expect(organizacoesLivres(quatro, dois, 1).map((o) => o.id)).toEqual(["mae", "fora"]);
    expect(haOrganizacaoLivre(quatro, [novo(["mae", "f1"]), novo(["f2", "fora"])])).toBe(false);
  });
  it("copia os acessos de outro: junta as organizações da mesma role, sem ids, âmbitos nem vínculos inativos", () => {
    const v = (organizacaoId: string, roleId: string, extra = {}) => ({ organizacaoId, roleId, ativo: true, ambitos: { "a.view": "ORG" as const }, membershipId: `m-${organizacaoId}`, ...extra });
    const r = copiarVinculos([v("mae", "gm"), v("f2", "gf2"), v("f1", "so1"), v("fora", "tx", { ativo: false })], rs, quatro, editorTudo);
    expect(r).toEqual({ vinculos: [
      { organizacaoId: "mae", outrasOrganizacoes: ["f2"], roleId: "gm", ativo: true, ambitos: {} },
      { organizacaoId: "f1", outrasOrganizacoes: [], roleId: "so1", ativo: true, ambitos: {} },
    ], deFora: [] });
    expect(desdobrarVinculos(r.vinculos, rs, quatro).map((x) => x.roleId)).toEqual(["gm", "gf2", "so1"]);
  });
  it("o que não se pode atribuir fica de fora e diz-se", () => {
    const comSuper = [...rs, role("su", "mae", { codigo: "super_admin" })];
    const base = { ativo: true, ambitos: {} };
    expect(copiarVinculos([{ ...base, organizacaoId: "mae", roleId: "su" }, { ...base, organizacaoId: "escondida", roleId: "tec" }], comSuper, quatro, editorTudo)).toEqual({ vinculos: [], deFora: ["mae", "escondida"] });
    expect(copiarVinculos([{ ...base, organizacaoId: "f1", roleId: "tec" }], rs, quatro, { administradorSistema: false, codigos: [] }).deFora).toEqual(["f1"]);
  });
});
