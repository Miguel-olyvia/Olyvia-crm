import { describe, expect, it } from "vitest";
import type { Negocio } from "@/lib/bms/tipos";
import type { Aberto } from "./AcoesVenda";
import { passoAntes, seguir, voltarDe, type Rasto } from "./rasto";

const n = { id: "n1", titulo: "Loja", edificio_id: null, levantamento_via: null } as unknown as Negocio, TUDO = { vias: true, levantamento: true };
const j = (que: "via" | "visita" | "acesso" | "levantamento" | "orcamento" | "validar" | "ficha" | "pagamento"): Aberto => ({ que, negocio: n }) as Aberto;
const andar = (...js: Aberto[]): Rasto => js.slice(1).reduce<Rasto | null>((r, para, i) => seguir(r, js[i]!, para), null)!;

describe("voltar atrás nas janelas da venda", () => {
  it("volta à janela de onde se veio, uma de cada vez", () => {
    const via = j("via"), acesso = j("acesso"), visita = j("visita"), r = andar(via, acesso, visita);
    const um = voltarDe(r, visita, n, TUDO)!, dois = voltarDe(um, um.para, n, TUDO)!;
    expect([um.para.que, dois.para.que]).toEqual(["acesso", "via"]);
  });
  it("trocar entre duas janelas não faz o caminho crescer", () => {
    const r = andar(j("via"), j("acesso"), j("visita"), j("acesso"));
    expect(r.atras.map((a) => a.que)).toEqual(["via"]);
  });
  it("aberta logo a meio, vai para o passo anterior", () => {
    expect(voltarDe(null, j("acesso"), n, TUDO)?.para.que).toBe("via");
    expect(voltarDe(null, j("orcamento"), n, TUDO)?.para.que).toBe("levantamento");
    expect(passoAntes(j("levantamento"), { ...n, levantamento_via: "visita" } as Negocio, TUDO)?.que).toBe("visita");
    expect(passoAntes(j("levantamento"), { ...n, levantamento_via: "cliente", levantamento_enviado_em: "2026-12-23", edificio_id: "e1" } as Negocio, TUDO)?.que).toBe("validar");
    // sem o SQL das vias ou do levantamento, não se manda para uma janela que não há
    expect(voltarDe(null, j("orcamento"), n, { vias: false, levantamento: false })?.para.que).toBe("ficha");
  });
  it("a primeira janela só se fecha", () => {
    expect(voltarDe(null, j("pagamento"), n, TUDO)).toBeNull();
    expect(voltarDe(null, j("ficha"), n, TUDO)).toBeNull();
    expect(voltarDe(null, { que: "novo" }, null, TUDO)).toBeNull();
  });
  it("o caminho de outra janela não conta", () => {
    expect(voltarDe(andar(j("via"), j("acesso")), j("pagamento"), n, TUDO)).toBeNull();
  });
  it("reabre com o negócio de agora, menos a chamada, que é a mesma", () => {
    const agora = { ...n, titulo: "Loja do Chiado", edificio_id: "e1" } as Negocio, ligar = { que: "ligar", negocio: n } as Aberto, via = j("via");
    expect(voltarDe(seguir(null, j("levantamento"), j("orcamento")), j("orcamento"), agora, TUDO)?.para).toMatchObject({ que: "levantamento", negocio: { titulo: "Loja do Chiado" } });
    const r = seguir(null, ligar, via);
    expect(voltarDe(r, via, agora, TUDO)?.para).toBe(ligar);
  });
});
