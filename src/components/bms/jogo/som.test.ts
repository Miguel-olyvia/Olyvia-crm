import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ligarSom, notasDoSom, somLigado, tocar, type Som } from "./som";

const TODOS: Som[] = [
  "pousar", "rodar", "apagar", "erro", "escolher", "guardar", "conquista", "piso", "desenhar", "tarefa",
];

function fazerContexto() {
  const criados = { osc: 0 };
  const Ctor = vi.fn(function (this: Record<string, unknown>) {
    this.state = "running";
    this.currentTime = 0;
    this.destination = {};
    this.resume = vi.fn().mockResolvedValue(undefined);
    this.createGain = () => ({
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    });
    this.createOscillator = () => {
      criados.osc++;
      return {
        type: "sine",
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
    };
  });
  return { Ctor, criados };
}

describe("som", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).AudioContext;
  });

  it("todos os sons têm notas válidas e curtas", () => {
    for (const s of TODOS) {
      const notas = notasDoSom(s);
      expect(notas.length).toBeGreaterThan(0);
      let fim = 0;
      for (const x of notas) {
        expect(x.freq).toBeGreaterThanOrEqual(80);
        expect(x.freq).toBeLessThanOrEqual(4000);
        expect(x.duracao).toBeGreaterThan(0);
        expect(x.inicio).toBeGreaterThanOrEqual(0);
        expect(x.volume).toBeGreaterThan(0);
        expect(x.volume).toBeLessThanOrEqual(1);
        fim = Math.max(fim, x.inicio + x.duracao);
      }
      expect(fim).toBeLessThanOrEqual(s === "conquista" ? 1.2 : 0.6);
    }
  });

  it("a conquista tem 3 ou 4 notas a subir", () => {
    const f = notasDoSom("conquista").map((x) => x.freq);
    expect([3, 4]).toContain(f.length);
    expect([...f].sort((a, b) => a - b)).toEqual(f);
  });

  it("tocar não lança sem AudioContext", () => {
    window.dispatchEvent(new Event("pointerdown"));
    for (const s of TODOS) expect(() => tocar(s)).not.toThrow();
  });

  it("ligarSom e somLigado persistem", () => {
    ligarSom(false);
    expect(somLigado()).toBe(false);
    expect(window.localStorage.getItem("bmg-jogo-som")).toBe("0");
    ligarSom(true);
    expect(somLigado()).toBe(true);
    expect(window.localStorage.getItem("bmg-jogo-som")).toBe("1");
  });

  it("desligado não cria nada; ligado toca depois do gesto", () => {
    const { Ctor, criados } = fazerContexto();
    (window as unknown as Record<string, unknown>).AudioContext = Ctor;
    window.dispatchEvent(new Event("pointerdown"));

    ligarSom(false);
    tocar("pousar");
    expect(Ctor).not.toHaveBeenCalled();

    ligarSom(true);
    tocar("pousar");
    expect(Ctor).toHaveBeenCalledTimes(1);
    expect(criados.osc).toBeGreaterThan(0);

    // rajada ignorada
    const antes = criados.osc;
    tocar("rodar");
    expect(criados.osc).toBe(antes);
  });
});
