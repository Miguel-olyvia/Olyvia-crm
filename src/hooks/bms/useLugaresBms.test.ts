import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ geo: vi.fn(), rua: "" }));
vi.mock("@/lib/addresses/procurarCodigoPostal", () => ({ geocodificarCp7: f.geo, procurarCodigoPostal: async () => ({ concelho: "Lisboa", rua: f.rua }) }));
import type { Edificio } from "@/lib/bms/tipos";
import { useLugares } from "./useLugaresBms";

const e = (id: string, morada: string | null, x = {}) => ({ id, nome: id, morada, latitude: null, longitude: null, ...x }) as unknown as Edificio;
beforeEach(() => { sessionStorage.clear(); f.geo.mockReset(); f.rua = ""; });

describe("onde fica cada edifício", () => {
  it("as coordenadas do edifício mandam; senão, o ponto do código postal; sem código fica de fora", async () => {
    f.geo.mockResolvedValue({ lat: 38.72, lng: -9.14 }); const l = [e("certo", null, { latitude: 38.7, longitude: -9.2 }), e("rua", "Rua A, 1000-001 Lisboa"), e("nada", "Rua B")];
    const { result } = renderHook(() => useLugares(l)); await waitFor(() => expect(result.current.aProcurar).toBe(0));
    expect(result.current.lugares.get("certo")).toMatchObject({ lat: 38.7, precisao: "porta" }); expect(result.current.lugares.get("rua")).toEqual({ lat: 38.72, lng: -9.14, concelho: "Lisboa", precisao: "rua" }); expect(result.current.semLugar.map((x) => x.id)).toEqual(["nada"]);
    expect(f.geo).toHaveBeenCalledTimes(1); expect(f.geo.mock.calls[0]![0]).toBe("1000-001");
    const { result: outra } = renderHook(() => useLugares(l)); expect(outra.current.lugares.has("rua")).toBe(true); expect(f.geo).toHaveBeenCalledTimes(1);
  });
  it("o lugar conferido para o mapa vale mais do que o código postal, e nem se pergunta por ele", async () => {
    const { result } = renderHook(() => useLugares([e("x", "Av. da Liberdade 1, 1000-001", { mapa_latitude: "38.7201", mapa_longitude: "-9.1401", mapa_precisao: "porta", mapa_concelho: "Lisboa" })]));
    expect(result.current.lugares.get("x")).toEqual({ lat: 38.7201, lng: -9.1401, concelho: "Lisboa", precisao: "porta" }); expect(f.geo).not.toHaveBeenCalled();
  });
  it("com o código postal de outra rua não vai para o mapa: diz-se que falta o lugar", async () => {
    f.geo.mockResolvedValue({ lat: 38.718, lng: -9.162 }); f.rua = "Largo Doutor António Viana";
    const { result } = renderHook(() => useLugares([e("x", "Av. da Liberdade 1, 1000-001 Lisboa")])); await waitFor(() => expect(result.current.semLugar).toHaveLength(1)); expect(result.current.lugares.size).toBe(0);
  });
  it("um código que não existe não fica guardado como se fosse para sempre", async () => {
    f.geo.mockResolvedValue(null); const l = [e("x", "Rua, 9999-999")]; const { result } = renderHook(() => useLugares(l));
    await waitFor(() => expect(result.current.semLugar).toHaveLength(1)); expect(sessionStorage.getItem("bms-codigos-postais-2")).toBe("{}");
  });
  it("com o serviço em baixo desiste depressa, diz quantos faltam e deixa tentar outra vez", async () => {
    f.geo.mockRejectedValue(new Error("rede")); const l = Array.from({ length: 40 }, (_, i) => e(`e${i}`, `Rua, 2000-${100 + i}`)); const { result } = renderHook(() => useLugares(l));
    await waitFor(() => expect(result.current.falhou).toBe(40)); expect(f.geo.mock.calls.length).toBeLessThan(15); expect(result.current.aProcurar).toBe(0);
    f.geo.mockResolvedValue({ lat: 38.72, lng: -9.14 }); act(() => result.current.repetir()); await waitFor(() => expect(result.current.lugares.size).toBe(40));
  });
});
