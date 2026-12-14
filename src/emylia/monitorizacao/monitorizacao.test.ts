import { describe, expect, it } from "vitest";
import { intervalo, nomeDaPagina, tempo } from "./monitorizacao";

const t = (k: string) => ({ "sidebar.cerebro": "Cérebro", "sidebar.controloGestao": "Controlo de Gestão", "sidebar.acessosOlyvia": "Acessos à Olyvia", "sidebar.usersProfiles": "Utilizadores e perfis" } as Record<string, string>)[k] ?? k;

describe("monitorização", () => {
  it("tempo em palavras", () => {
    expect(tempo(0)).toBe("0 s");
    expect(tempo(45)).toBe("45 s");
    expect(tempo(600)).toBe("10 min");
    expect(tempo(3900)).toBe("1 h 05");
  });

  it("o nome da página vem do menu", () => {
    expect(nomeDaPagina("/cerebro", t)).toBe("Cérebro");
    expect(nomeDaPagina("/controlo-gestao", t)).toBe("Controlo de Gestão");
    expect(nomeDaPagina("/utilizadores-perfis?aba=acessos", t)).toBe("Acessos à Olyvia");
    expect(nomeDaPagina("/negocios?vista=operacoes", t)).toBe("Operações");
    expect(nomeDaPagina("/home", t)).toBe("Hoje");
  });

  it("sem entrada no menu: o caminho em palavras", () => {
    expect(nomeDaPagina("/coisa-nova/:id", t)).toBe("Coisa nova · ficha");
  });

  it("hoje começa à meia-noite", () => {
    const { desde } = intervalo("hoje", new Date(2026, 11, 14, 15, 30));
    expect(desde.getHours()).toBe(0);
    expect(desde.getDate()).toBe(14);
  });
});
