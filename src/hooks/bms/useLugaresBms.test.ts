import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ geo: vi.fn() }));
vi.mock("@/lib/addresses/procurarCodigoPostal", () => ({ geocodificarCp7: f.geo, procurarCodigoPostal: async () => ({ concelho: "Lisboa" }) }));
import type { Edificio } from "@/lib/bms/tipos";
import { useLugares } from "./useLugaresBms";

const e = (id: string, morada: string | null, x = {}) => ({ id, nome: id, morada, latitude: null, longitude: null, ...x }) as unknown as Edificio;
beforeEach(() => { sessionStorage.clear(); f.geo.mockReset(); });

describe("onde fica cada edifício", () => {
  it("as coordenadas do edifício mandam; senão, o ponto do código postal; sem código fica de fora", async () => {
    f.geo.mockResolvedValue({ lat: 38.72, lng: -9.14 }); const l = [e("certo", null, { latitude: 38.7, longitude: -9.2 }), e("rua", "Rua A, 1000-001 Lisboa"), e("nada", "Rua B")];
    const { result } = renderHook(() => useLugares(l)); await waitFor(() => expect(result.current.aProcurar).toBe(0));
    expect(result.current.lugares.get("certo")).toMatchObject({ lat: 38.7, certo: true }); expect(result.current.lugares.get("rua")).toEqual({ lat: 38.72, lng: -9.14, concelho: "Lisboa", certo: false }); expect(result.current.semLugar.map((x) => x.id)).toEqual(["nada"]);
    expect(f.geo).toHaveBeenCalledTimes(1); expect(f.geo.mock.calls[0]![0]).toBe("1000-001");
    const { result: outra } = renderHook(() => useLugares(l)); expect(outra.current.lugares.has("rua")).toBe(true); expect(f.geo).toHaveBeenCalledTimes(1);
  });
  it("um código que não existe não fica guardado como se fosse para sempre", async () => {
    f.geo.mockResolvedValue(null); const l = [e("x", "Rua, 9999-999")]; const { result } = renderHook(() => useLugares(l));
    await waitFor(() => expect(result.current.semLugar).toHaveLength(1)); expect(sessionStorage.getItem("bms-codigos-postais")).toBe("{}");
  });
  it("com o serviço em baixo desiste depressa, diz quantos faltam e deixa tentar outra vez", async () => {
    f.geo.mockRejectedValue(new Error("rede")); const l = Array.from({ length: 40 }, (_, i) => e(`e${i}`, `Rua, 2000-${100 + i}`)); const { result } = renderHook(() => useLugares(l));
    await waitFor(() => expect(result.current.falhou).toBe(40)); expect(f.geo.mock.calls.length).toBeLessThan(15); expect(result.current.aProcurar).toBe(0);
    f.geo.mockResolvedValue({ lat: 38.72, lng: -9.14 }); act(() => result.current.repetir()); await waitFor(() => expect(result.current.lugares.size).toBe(40));
  });
});
