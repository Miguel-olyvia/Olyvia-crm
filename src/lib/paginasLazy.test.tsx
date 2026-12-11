// 11/12 (Rúben: «o ecrã todo fica branco»): páginas que se pré-carregam e a barra enquanto o React espera pelo código (paginasLazy.ts)
import { Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { lazyPagina, precarregarRota, registarPrecarga, usePaginaACarregar } from "./paginasLazy";

function adiado() {
  let ok!: (v: { default: () => JSX.Element }) => void;
  const p = new Promise<{ default: () => JSX.Element }>((r) => { ok = r; });
  return { p, ok };
}

describe("páginas que se pré-carregam", () => {
  it("o menu pede o código pelo endereço (o mais comprido ganha) e só uma vez", async () => {
    const a = vi.fn(async () => ({ default: () => <p>A</p> })), b = vi.fn(async () => ({ default: () => <p>B</p> }));
    const A = lazyPagina(a), B = lazyPagina(b);
    registarPrecarga({ "/teste-cat": A, "/teste-cat/produtos": B });
    precarregarRota("/teste-cat/produtos?x=1");
    precarregarRota("/teste-cat/produtos");
    precarregarRota("/teste-catalogo"); // não é «/teste-cat»
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    precarregarRota("/teste-cat/servicos");
    expect(a).toHaveBeenCalledTimes(1);
  });

  it("com o código já pré-carregado, a página abre sem barra; sem ele, a barra fica até o código chegar", async () => {
    const d = adiado();
    const P = lazyPagina(() => d.p);
    const { result } = renderHook(() => usePaginaACarregar());
    expect(result.current).toBe(false);
    render(<Suspense fallback={<p>esqueleto</p>}><P /></Suspense>);
    expect(screen.getByText("esqueleto")).toBeTruthy();
    expect(result.current).toBe(true);
    await act(async () => { d.ok({ default: () => <p>pronta</p> }); await d.p; });
    expect(await screen.findByText("pronta")).toBeTruthy();
    expect(result.current).toBe(false);

    const Q = lazyPagina(async () => ({ default: () => <p>já cá</p> }));
    await Q.precarregar();
    render(<Suspense fallback={<p>esqueleto 2</p>}><Q /></Suspense>);
    expect(result.current).toBe(false);
    expect(await screen.findByText("já cá")).toBeTruthy();
  });

  it("um erro a pré-carregar não fica guardado: o clique tenta outra vez", async () => {
    let vez = 0;
    const f = vi.fn(async () => { vez++; if (vez === 1) throw new Error("rede"); return { default: () => <p>ok</p> }; });
    const P = lazyPagina(f);
    await expect(P.precarregar()).rejects.toThrow("rede");
    await expect(P.precarregar()).resolves.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
