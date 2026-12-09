import { describe, expect, it } from "vitest";
import { criarDitado, criarLeitura } from "./voz";

/* eslint-disable @typescript-eslint/no-explicit-any */
class SRFalso {
  static ultimo: SRFalso | null = null;
  static recusar = false;
  lang = ""; interimResults = false; continuous = true; maxAlternatives = 0;
  onstart: any; onresult: any; onerror: any; onend: any;
  constructor() { SRFalso.ultimo = this; }
  start() { setTimeout(() => { if (SRFalso.recusar) { this.onerror({ error: "not-allowed" }); this.onend(); } else this.onstart(); }, 0); }
  stop() { setTimeout(() => this.onend(), 0); }
  dizer(t: string, final: boolean) { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: final })] }); }
}

describe("voz do Analista (browser)", () => {
  it("sem suporte no browser: null (a maquete esconde os botões)", () => {
    expect(criarDitado({})).toBeNull();
    expect(criarLeitura({})).toBeNull();
  });

  it("ditado em pt-PT: parcial, final e estado", async () => {
    const d = criarDitado({ webkitSpeechRecognition: SRFalso })!;
    const finais: string[] = [], parciais: string[] = [], estados: string[] = [];
    d.onFinal((e) => finais.push(e.text)); d.onPartial((e) => parciais.push(e.text)); d.onState((e) => estados.push(e.state));
    await d.start();
    expect(d.active()).toBe(true);
    expect(SRFalso.ultimo!.lang).toBe("pt-PT");
    SRFalso.ultimo!.dizer("como está", false);
    SRFalso.ultimo!.dizer("como está a empresa", true);
    await d.stop(); await new Promise((ok) => setTimeout(ok, 5));
    expect(parciais[0]).toBe("como está");
    expect(finais).toEqual(["como está a empresa"]);
    expect(estados).toEqual(["listening", "idle"]);
    expect(d.active()).toBe(false);
  });

  it("microfone recusado: erro not_granted", async () => {
    SRFalso.recusar = true;
    const d = criarDitado({ SpeechRecognition: SRFalso })!;
    await expect(d.start()).rejects.toMatchObject({ code: "not_granted" });
    SRFalso.recusar = false;
  });

  it("leitura por frases, com a voz pt-PT, e parar", async () => {
    const ditas: { text: string; lang: string; voice: unknown }[] = [];
    let cancelada = 0;
    const ss = {
      getVoices: () => [{ lang: "en-US" }, { lang: "pt-BR" }, { lang: "pt-PT", name: "Joana" }],
      speak: (u: any) => { ditas.push({ text: u.text, lang: u.lang, voice: u.voice }); setTimeout(() => u.onend(), 0); },
      cancel: () => { cancelada++; },
    };
    function U(this: any, t: string) { this.text = t; }
    const l = criarLeitura({ speechSynthesis: ss, SpeechSynthesisUtterance: U })!;
    const estados: string[] = []; l.onState((e) => estados.push(e.state));
    await l.speak("Margem de 38,1 %. " + "Muito texto. ".repeat(40), { language: "pt-PT" });
    expect(ditas.length).toBeGreaterThan(1);
    expect(ditas.every((d) => d.lang === "pt-PT" && (d.voice as { name: string }).name === "Joana")).toBe(true);
    expect(ditas.map((d) => d.text).join(" ")).toContain("Margem de 38,1 %.");
    expect(estados).toEqual(["speaking", "idle"]);
    // parar a meio
    const p = l.speak("Uma. Duas. " + "Três frases longas para partir. ".repeat(20));
    await l.stop(); await p;
    expect(l.active()).toBe(false);
    expect(cancelada).toBeGreaterThan(0);
  });
});


// 09/12 · mais causas, com o erro original do browser; depois de arrancar, o motivo segue no onState
describe("voz do Analista · causas dos erros", () => {
  class SRErro {
    static erro = ""; static depois = false; static ultimo: SRErro | null = null;
    lang = ""; interimResults = false; continuous = true; maxAlternatives = 0;
    onstart: any; onresult: any; onerror: any; onend: any;
    constructor() { SRErro.ultimo = this; }
    start() { setTimeout(() => { if (SRErro.depois) { this.onstart(); this.onerror({ error: SRErro.erro }); this.onend(); } else { this.onerror({ error: SRErro.erro }); this.onend(); } }, 0); }
    stop() { setTimeout(() => this.onend(), 0); }
  }
  it("rede antes de arrancar: code «network» com o detalhe do browser", async () => {
    SRErro.erro = "network"; SRErro.depois = false;
    const d = criarDitado({ SpeechRecognition: SRErro })!;
    await expect(d.start()).rejects.toMatchObject({ code: "network", detalhe: "network" });
  });
  it("sem microfone depois de arrancar: o onState leva o motivo «no_mic»", async () => {
    SRErro.erro = "audio-capture"; SRErro.depois = true;
    const d = criarDitado({ SpeechRecognition: SRErro })!;
    const motivos: (string | undefined)[] = [];
    d.onState((e) => { if (e.state === "idle") motivos.push(e.reason); });
    await d.start(); await new Promise((ok) => setTimeout(ok, 10));
    expect(motivos).toEqual(["no_mic"]);
  });
  it("parado à mão (aborted): sem motivo", async () => {
    SRErro.erro = "aborted"; SRErro.depois = true;
    const d = criarDitado({ SpeechRecognition: SRErro })!;
    const motivos: (string | undefined)[] = [];
    d.onState((e) => { if (e.state === "idle") motivos.push(e.reason); });
    await d.start(); await new Promise((ok) => setTimeout(ok, 10));
    expect(motivos).toEqual([undefined]);
  });
});
