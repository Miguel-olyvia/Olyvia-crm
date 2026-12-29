import { describe, expect, it } from "vitest";
import { enderecoContacto, enderecoProcura, lerContacto, lerFiltros, lerProcura, lerTelemovel, melhorNumero } from "./apollo";

describe("Apollo: o que se pede", () => {
  it("os filtros vão no endereço, repetidos, e o que não se reconhece fica de fora", () => {
    const f = lerFiltros({ cargos: ["Facility Manager", " Office  Manager ", 3, ""], locais: ["Lisbon, Portugal"], setores: "x", tamanhos: ["11,50", "50"], pagina: -2 });
    expect(f).toEqual({ cargos: ["Facility Manager", "Office Manager"], locais: ["Lisbon, Portugal"], setores: [], tamanhos: ["11,50"], palavra: null, pagina: 1 });
    const u = new URL(enderecoProcura(f));
    expect(u.pathname).toBe("/api/v1/mixed_people/api_search");
    expect(u.searchParams.getAll("person_titles[]")).toEqual(["Facility Manager", "Office Manager"]);
    expect(u.searchParams.get("organization_num_employees_ranges[]")).toBe("11,50");
  });
  it("o telemóvel só se pede quando se escolheu pagar por ele", () => {
    expect(enderecoContacto("abc12345", false)).not.toContain("reveal_phone_number");
    const u = new URL(enderecoContacto("abc12345", true)).searchParams;
    expect([u.get("reveal_phone_number"), u.get("poll_only"), u.get("webhook_url")]).toEqual(["true", "true", null]);
  });
});

describe("Apollo: o que se lê", () => {
  it("a procura; sem a lista de pessoas não é «ninguém», é erro", () => {
    expect(lerProcura({ total_entries: 2, people: [{ id: "abc12345", first_name: "Rita", last_name_obfuscated: "Fo***s", title: null, has_email: true, has_direct_phone: "Maybe: please request", organization: { name: "Hotel" } }, { id: "mau id" }] }))
      .toEqual({ total: 2, pessoas: [{ id: "abc12345", nome: "Rita Fo***s", cargo: null, empresa: "Hotel", tem_email: true, tem_telemovel: false }] });
    expect(lerProcura({ error: "x" })).toBeNull(); expect(lerProcura({ people: [{ outro: 1 }] })).toBeNull(); expect(lerProcura({ people: [] })).toEqual({ total: 0, pessoas: [] });
  });
  const pessoa = { id: "abc12345", name: "Rita Fontes", email: "Rita@hotel.pt", linkedin_url: "http://www.linkedin.com/in/x", organization: { name: "Hotel", phone: {}, primary_phone: { number: "+351 213 000 000" }, estimated_num_employees: 40 }, contact: { phone_numbers: [{ sanitized_number: "+351213000001", type: "work_hq" }, { sanitized_number: "+351912000001", type: "mobile" }] } };
  it("um contacto custa 1; com telemóvel já conhecido custa 9; a caminho fica à espera", () => {
    expect(lerContacto({ person: pessoa }, false)).toMatchObject({ creditos: 1, pedido: null, dados: { email: "Rita@hotel.pt", empresa_telefone: "+351 213 000 000", trabalhadores: 40, telefone: null, linkedin: "https://www.linkedin.com/in/x" } });
    expect(lerContacto({ person: pessoa }, true)).toMatchObject({ creditos: 9, dados: { telefone: "+351912000001" } });
    expect(lerContacto({ person: { ...pessoa, contact: null }, phone_enrichment: { status: "pending" }, request_id_str: "-9123" }, true)).toMatchObject({ creditos: 1, pedido: "-9123" });
    expect(lerContacto({ person: { ...pessoa, contact: null }, phone_enrichment: { status: "skipped" }, request_id_str: "-9123" }, true)).toMatchObject({ pedido: null, creditos: 1 });
    // «pending» sem número de pedido, ou nada sobre o telemóvel: conta-se como gasto
    expect(lerContacto({ person: { ...pessoa, contact: null }, phone_enrichment: { status: "pending" } }, true)).toMatchObject({ pedido: null, creditos: 9 });
    expect(lerContacto({ person: { ...pessoa, contact: null } }, true)).toMatchObject({ creditos: 9 });
    expect(lerContacto({ erro: 1 }, false)).toBe("estranho");
    expect(lerContacto({ person: null }, true)).toBeNull();
    expect(lerContacto({ person: { ...pessoa, email: "email_not_unlocked@domain.com" } }, false)).toMatchObject({ dados: { email: null } });
  });
  it("o telemóvel: a chegar, chegou, não há, ou não se sabe", () => {
    expect(lerTelemovel(404, { error_details: { code: "WEBHOOK_RESULT.NOT_FOUND.RESULT_PENDING" } })).toEqual({ que: "a_chegar" });
    expect(lerTelemovel(200, { webhook_status: "skipped", webhook_result: { people: [{ phone_numbers: [{ sanitized_number: "+351912", type_cd: "mobile", status_cd: "valid_number" }] }] } })).toEqual({ que: "acabou", telefone: "+351912" });
    expect(lerTelemovel(200, { webhook_result: { people: [{ phone_numbers: [] }] } })).toEqual({ que: "acabou", telefone: null });
    expect(lerTelemovel(410, null)).toEqual({ que: "perdido" });
    expect(lerTelemovel(401, null)).toEqual({ que: "erro" });
    expect(melhorNumero([{ sanitized_number: "1", type_cd: "mobile", status_cd: "invalid_number" }])).toBeNull();
  });
});
