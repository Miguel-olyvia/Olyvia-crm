// BMG-Services (fase 5): as regras puras das fotografias (formato, tamanho, caminho no bucket privado e limpeza quando o registo
// falha), do relatório (meses) e da Edge Function bmg-portal (mensagem quando ainda não está publicada).
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: (...a: unknown[]) => estado.upload(...a), remove: (...a: unknown[]) => estado.remove(...a) }) },
    rpc: (...a: unknown[]) => estado.rpc(...a),
  },
}));

import { caminhoNovo, carregarFoto, MAX_BYTES_FOTO, validarFicheiroFoto } from "@/hooks/bmg/useFotos";
import { mensagemErroFuncao, MSG_FUNCAO_NAO_PUBLICADA } from "@/hooks/bmg/edgeBmgPortal";
import { inicioMes, mesesRecentes, nomeMes } from "@/hooks/bmg/useRelatorio";

beforeEach(() => {
  estado.upload.mockReset().mockResolvedValue({ data: {}, error: null });
  estado.remove.mockReset().mockResolvedValue({ data: [], error: null });
  estado.rpc.mockReset();
});

describe("fotografias", () => {
  it("aceita JPEG/PNG/WebP até 25 MB; recusa o resto", () => {
    expect(validarFicheiroFoto({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(validarFicheiroFoto({ type: "image/webp", size: MAX_BYTES_FOTO })).toBeNull();
    expect(validarFicheiroFoto({ type: "image/gif", size: 1000 })).toMatch(/Formato não aceite/);
    expect(validarFicheiroFoto({ type: "image/png", size: MAX_BYTES_FOTO + 1 })).toMatch(/25 MB/);
    expect(validarFicheiroFoto({ type: "image/png", size: 0 })).toMatch(/25 MB/);
  });

  it("o caminho usa o prefixo do servidor ({dona}/{edificio}/) e a extensão do tipo", () => {
    expect(caminhoNovo("o1/e1/", "image/png", "abc")).toBe("o1/e1/abc.png");
    expect(caminhoNovo("o1/e1/", "image/jpeg", "abc")).toBe("o1/e1/abc.jpg");
  });

  it("carrega no bucket, regista e tira do bucket a fotografia substituída", async () => {
    estado.rpc.mockResolvedValue({ data: { foto_id: "f1", caminho_substituido: "o1/e1/velha.jpg" }, error: null });
    const ficheiro = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const r = await carregarFoto({ edificio: "e1", prefixo: "o1/e1/", ficheiro, tipo: "fachada", face: "frente" });
    expect(r.foto_id).toBe("f1");
    const caminho = estado.upload.mock.calls[0]![0] as string;
    expect(caminho).toMatch(/^o1\/e1\/[0-9a-f-]+\.jpg$/);
    expect(estado.rpc).toHaveBeenCalledWith("bmg_registar_foto", { p_dados: expect.objectContaining({ edificio_id: "e1", tipo: "fachada", caminho, face: "frente" }) });
    expect(estado.remove).toHaveBeenCalledWith(["o1/e1/velha.jpg"]);
  });

  it("se o registo falhar, o ficheiro acabado de carregar sai do bucket e o erro do servidor segue", async () => {
    estado.rpc.mockResolvedValue({ data: null, error: { message: "BMG080: Sem permissão para editar este edifício.", code: "P0001" } });
    const ficheiro = new File(["x"], "a.png", { type: "image/png" });
    await expect(carregarFoto({ edificio: "e1", prefixo: "o1/e1/", ficheiro, tipo: "normal" })).rejects.toBeTruthy();
    const caminho = estado.upload.mock.calls[0]![0] as string;
    expect(estado.remove).toHaveBeenCalledWith([caminho]);
  });

  it("um ficheiro recusado nem chega ao bucket", async () => {
    await expect(carregarFoto({ edificio: "e1", prefixo: "o1/e1/", ficheiro: new File(["x"], "a.gif", { type: "image/gif" }), tipo: "normal" })).rejects.toThrow(/Formato não aceite/);
    expect(estado.upload).not.toHaveBeenCalled();
  });
});

describe("relatório: meses", () => {
  it("inicioMes, nomeMes e os últimos meses (o corrente primeiro, sem meses futuros)", () => {
    expect(inicioMes(new Date(2026, 11, 16))).toBe("2026-12-01");
    expect(nomeMes("2026-10-01")).toBe("outubro de 2026");
    expect(nomeMes(null)).toBe("—");
    expect(mesesRecentes(3, new Date(2026, 0, 10))).toEqual(["2026-01-01", "2025-12-01", "2025-11-01"]);
  });
});

describe("Edge Function bmg-portal: mensagens", () => {
  it("404 da plataforma ou pedido que não chega = função não publicada", async () => {
    const r404 = new Response(JSON.stringify({ code: "NOT_FOUND", message: "Requested function was not found" }), { status: 404 });
    expect(await mensagemErroFuncao({ name: "FunctionsHttpError", message: "x", context: r404 })).toBe(MSG_FUNCAO_NAO_PUBLICADA);
    expect(await mensagemErroFuncao({ name: "FunctionsFetchError", message: "Failed to send a request to the Edge Function" })).toBe(MSG_FUNCAO_NAO_PUBLICADA);
  });

  it("um erro da própria função mostra a mensagem dela", async () => {
    const r = new Response(JSON.stringify({ error: "codigo_invalido", message: "Código errado. Restam 2 tentativas." }), { status: 400 });
    expect(await mensagemErroFuncao({ name: "FunctionsHttpError", message: "x", context: r })).toBe("Código errado. Restam 2 tentativas.");
  });
});
