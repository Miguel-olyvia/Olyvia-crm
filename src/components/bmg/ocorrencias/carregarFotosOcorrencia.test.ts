// BMG-Services (20270166300000): carregar fotografias da ocorrência (bucket primeiro, depois bmg_registar_foto_ocorrencia; se o
// registo falhar o ficheiro sai do bucket), carregar várias (as que falham ficam assinaladas) e apagar (a RPC devolve o caminho).
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: (b: string) => ({ upload: (...a: unknown[]) => estado.upload(b, ...a), remove: (...a: unknown[]) => estado.remove(b, ...a) }) },
    rpc: (...a: unknown[]) => estado.rpc(...a),
  },
}));

import { carregarFotoOcorrencia, carregarFotosOcorrencia, prefixoFotosOcorrencia } from "@/hooks/bmg/useOcorrencias";

const OC = "11111111-2222-3333-4444-555555555555";
const ficheiro = (nome: string, tipo = "image/jpeg") => new File(["x"], nome, { type: tipo });

beforeEach(() => {
  estado.upload.mockReset().mockResolvedValue({ data: {}, error: null });
  estado.remove.mockReset().mockResolvedValue({ data: [], error: null });
  estado.rpc.mockReset();
});

describe("fotografias da ocorrência", () => {
  it("carrega em bmg-fotos com o prefixo oc/{ocorrencia}/ e regista com a legenda", async () => {
    estado.rpc.mockResolvedValue({ data: { foto_id: "f1" }, error: null });
    const id = await carregarFotoOcorrencia(OC, { ficheiro: ficheiro("a.jpg"), legenda: "  Teto  " });
    expect(id).toBe("f1");
    expect(prefixoFotosOcorrencia(OC)).toBe(`oc/${OC}/`);
    const [bucket, caminho, , opcoes] = estado.upload.mock.calls[0]! as [string, string, File, { contentType: string; upsert: boolean }];
    expect(bucket).toBe("bmg-fotos");
    expect(caminho).toMatch(new RegExp(`^oc/${OC}/[0-9a-f-]{36}\\.jpg$`));
    expect(opcoes).toEqual({ contentType: "image/jpeg", upsert: false });
    expect(estado.rpc).toHaveBeenCalledWith("bmg_registar_foto_ocorrencia", { p_dados: { ocorrencia_id: OC, caminho, legenda: "Teto" } });
    expect(estado.remove).not.toHaveBeenCalled();
  });

  it("se o registo falhar, o ficheiro sai do bucket e o erro segue", async () => {
    estado.rpc.mockResolvedValue({ data: null, error: { message: "BMG005: no máximo 30 fotografias por ocorrência.", code: "22023" } });
    await expect(carregarFotoOcorrencia(OC, { ficheiro: ficheiro("a.png", "image/png") })).rejects.toBeTruthy();
    const caminho = estado.upload.mock.calls[0]![1] as string;
    expect(estado.remove).toHaveBeenCalledWith("bmg-fotos", [caminho]);
  });

  it("um ficheiro recusado (tipo) nem chega ao bucket", async () => {
    await expect(carregarFotoOcorrencia(OC, { ficheiro: ficheiro("a.gif", "image/gif") })).rejects.toThrow(/Formato não aceite/);
    expect(estado.upload).not.toHaveBeenCalled();
  });

  it("várias: conta as carregadas e assinala as que falharam; se nenhuma ficar, falha com a mensagem do servidor", async () => {
    estado.rpc
      .mockResolvedValueOnce({ data: { foto_id: "f1" }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "BMG005: legenda até 300 caracteres.", code: "22023" } })
      .mockResolvedValueOnce({ data: { foto_id: "f3" }, error: null });
    const r = await carregarFotosOcorrencia({ ocorrencia: OC, fotos: [{ ficheiro: ficheiro("1.jpg") }, { ficheiro: ficheiro("2.jpg") }, { ficheiro: ficheiro("3.jpg") }] });
    expect(r).toEqual({ carregadas: 2, falhas: ["legenda até 300 caracteres."], falhadas: [1] });

    estado.rpc.mockReset().mockResolvedValue({ data: null, error: { message: "BMG002: Sem permissão.", code: "42501" } });
    await expect(carregarFotosOcorrencia({ ocorrencia: OC, fotos: [{ ficheiro: ficheiro("4.jpg") }] })).rejects.toThrow("Sem permissão.");
  });
});
