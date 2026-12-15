// Os 8 passos do «Fecho do mês guiado»: as verificações são as de `motivoDeBloqueioDoFecho` (a função REAL), pela mesma ordem e
// com os mesmos textos; «dias por validar» é aviso (não bloqueio) com «Resolver» para a fila dos desvios.
import { describe, expect, it, vi } from "vitest";
import { motivoDeBloqueioDoFecho, type ArgsBloqueioDoFecho } from "@/lib/hr/resultadosFecho";

// O wrapper de rh-exemplo reexporta a função real; aqui entra sem os hooks (sem base).
vi.mock("@/components/rh-exemplo/hooks/useProcessamentoResultados", async () => {
  const real = await vi.importActual<typeof import("@/lib/hr/resultadosFecho")>("@/lib/hr/resultadosFecho");
  return { motivoDeBloqueioDoFecho: real.motivoDeBloqueioDoFecho };
});
// O botão «Detetar horas extra» dos avisos usa a base: aqui só interessa a ligação para a fila.
vi.mock("@/components/rh-exemplo/hooks/horasExtraReal", () => ({ useHorasExtraAcoes: () => ({ detetar: vi.fn(), aExecutar: false }), hojeLisboa: () => "2026-12-15" }));

import { HREF_FILA_DESVIOS } from "@/components/rh-exemplo/processamento/AvisosDeDesvios";
import { HREF_FILA_HORAS_EXTRA } from "@/components/rh-exemplo/processamento/AvisosDeHorasExtra";
import {
  HREF_CONFIGURACAO,
  ORDEM_DOS_BLOQUEIOS,
  ORDEM_DOS_PASSOS,
  motivosPorVerificacao,
  passosDoFecho,
  progressoDoFecho,
  type CodigoBloqueio,
  type EntradaPassos,
} from "./passosDoFecho";

const PESSOAS = ["p1", "p2"];

/** Tudo lido, tudo calculado: o fecho pode avançar. */
const argsOk = (): ArgsBloqueioDoFecho => ({
  direitosLidos: true,
  retribuicoes: "ok",
  codigos: "ok",
  regras: "ok",
  vinculos: "ok",
  subsidios: "ok",
  pessoasObrigatorias: PESSOAS,
  comCalculo: () => true,
  assiduidadeIncompleta: () => false,
  desviosNaoLidos: () => false,
  horasExtraNaoLidas: () => false,
  horasExtraPendentes: () => 0,
});

/** Faz falhar UMA verificação (a p2, nas que contam pessoas). */
const FALHA: Record<CodigoBloqueio, (a: ArgsBloqueioDoFecho) => ArgsBloqueioDoFecho> = {
  direitos: (a) => ({ ...a, direitosLidos: false }),
  retribuicoes: (a) => ({ ...a, retribuicoes: "erro" }),
  codigos: (a) => ({ ...a, codigos: "recusado" }),
  regras: (a) => ({ ...a, regras: "erro" }),
  subsidios: (a) => ({ ...a, subsidios: "recusado" }),
  vinculos: (a) => ({ ...a, vinculos: "erro" }),
  assiduidade: (a) => ({ ...a, assiduidadeIncompleta: (id) => id === "p2" }),
  desvios: (a) => ({ ...a, desviosNaoLidos: (id) => id === "p2" }),
  horas_extra: (a) => ({ ...a, horasExtraPendentes: (id) => (id === "p2" ? 3 : 0) }),
  calculo: (a) => ({ ...a, comCalculo: (id) => id !== "p2" }),
};
const comFalhas = (...codigos: CodigoBloqueio[]) => codigos.reduce((a, c) => FALHA[c](a), argsOk());

const SEM_AVISOS: EntradaPassos["avisos"] = {
  diasPorValidar: 0,
  assiduidadeIncompleta: 0,
  excessoPorDetetar: 0,
  horasExtraSemPermissao: 0,
  horasExtraEmAusenciaMin: 0,
  pessoasSemValor: 0,
};
const entrada = (extra: Partial<EntradaPassos> = {}): EntradaPassos => ({
  argsBloqueio: argsOk(),
  periodo: { estado: "aberto" },
  subsidiosAReler: false,
  avisos: SEM_AVISOS,
  comparacaoRevista: false,
  ...extra,
});
const passo = (passos: ReturnType<typeof passosDoFecho>, id: string) => passos.find((p) => p.id === id)!;

describe("a ordem das verificacoes e a de motivoDeBloqueioDoFecho", () => {
  it("para cada par, a que vem primeiro na lista e a que a funcao real devolve", () => {
    for (let i = 0; i < ORDEM_DOS_BLOQUEIOS.length; i += 1) {
      for (let j = i + 1; j < ORDEM_DOS_BLOQUEIOS.length; j += 1) {
        expect(motivoDeBloqueioDoFecho(comFalhas(ORDEM_DOS_BLOQUEIOS[j], ORDEM_DOS_BLOQUEIOS[i]))?.codigo).toBe(ORDEM_DOS_BLOQUEIOS[i]);
      }
    }
  });

  it("tudo a falhar: cada verificacao diz o seu motivo, e a primeira e o motivo do botao", () => {
    const tudo = comFalhas(...ORDEM_DOS_BLOQUEIOS);
    const motivos = motivosPorVerificacao(tudo);
    expect([...motivos.keys()]).toEqual(ORDEM_DOS_BLOQUEIOS);
    for (const codigo of ORDEM_DOS_BLOQUEIOS) expect(motivos.get(codigo)?.codigo).toBe(codigo);
    expect(motivoDeBloqueioDoFecho(tudo)?.codigo).toBe(ORDEM_DOS_BLOQUEIOS[0]);
  });

  it("os passos levam as verificacoes de bloqueio pela mesma ordem, e o primeiro bloqueio e o do botao", () => {
    const tudo = comFalhas(...ORDEM_DOS_BLOQUEIOS);
    const passos = passosDoFecho(entrada({ argsBloqueio: tudo }));
    expect(passos.map((p) => p.id)).toEqual(ORDEM_DOS_PASSOS);
    expect(passos).toHaveLength(8);
    const codigos = passos.flatMap((p) => p.verificacoes.map((v) => v.id)).filter((id) => (ORDEM_DOS_BLOQUEIOS as readonly string[]).includes(id));
    expect(codigos).toEqual(ORDEM_DOS_BLOQUEIOS);
    const primeiro = passos.flatMap((p) => p.verificacoes).find((v) => v.estado === "bloqueio");
    expect(primeiro?.id).toBe(motivoDeBloqueioDoFecho(tudo)?.codigo);
  });

  it("cada bloqueio usa o texto de hoje (rhProcReal.fecho.bloqueio.<codigo>) e o numero de pessoas da funcao real", () => {
    for (const codigo of ORDEM_DOS_BLOQUEIOS) {
      const args = comFalhas(codigo);
      const real = motivoDeBloqueioDoFecho(args);
      const v = passosDoFecho(entrada({ argsBloqueio: args })).flatMap((p) => p.verificacoes).find((x) => x.id === codigo);
      expect(v?.estado).toBe("bloqueio");
      expect(v?.texto?.chave).toBe(`rhProcReal.fecho.bloqueio.${codigo}`);
      if (real && "n" in real) expect(v?.texto?.valores).toEqual({ n: String(real.n) });
    }
  });

  it("sem nada a falhar: nenhum bloqueio, e a funcao real tambem deixa fechar", () => {
    const passos = passosDoFecho(entrada());
    expect(motivoDeBloqueioDoFecho(argsOk())).toBeNull();
    expect(passos.flatMap((p) => p.verificacoes).every((v) => v.estado === "ok")).toBe(true);
    expect(progressoDoFecho(passos)).toEqual({ ok: 6, total: 8, bloqueios: 0, pendentes: 0 });
  });
});

describe("avisos e resolver", () => {
  it("dias por validar e AVISO (nao bloqueio), com Resolver para a fila dos desvios", () => {
    const passos = passosDoFecho(entrada({ avisos: { ...SEM_AVISOS, diasPorValidar: 4 } }));
    const desvios = passo(passos, "desvios");
    expect(desvios.estado).toBe("aviso");
    const dias = desvios.verificacoes.find((v) => v.id === "diasPorValidar");
    expect(dias).toMatchObject({ estado: "aviso", resolver: HREF_FILA_DESVIOS, texto: { chave: "rhProcReal.aviso.diasPorValidar", valores: { n: "4" } } });
    expect(passos.some((p) => p.estado === "bloqueio")).toBe(false);
  });

  it("horas extra por decidir: bloqueio com Resolver para a fila das horas extra", () => {
    const v = passo(passosDoFecho(entrada({ argsBloqueio: comFalhas("horas_extra") })), "horas_extra").verificacoes[0];
    expect(v).toMatchObject({ id: "horas_extra", estado: "bloqueio", resolver: HREF_FILA_HORAS_EXTRA });
  });

  it("codigos, regras e subsidios levam a configuracao; retribuicoes, vinculos, direitos e calculo nao tem ligacao", () => {
    const tudo = passosDoFecho(entrada({ argsBloqueio: comFalhas(...ORDEM_DOS_BLOQUEIOS) })).flatMap((p) => p.verificacoes);
    const de = (id: string) => tudo.find((v) => v.id === id);
    expect(de("codigos")?.resolver).toBe(HREF_CONFIGURACAO.codigos);
    expect(de("regras")?.resolver).toBe(HREF_CONFIGURACAO.regras);
    expect(de("subsidios")?.resolver).toBe(HREF_CONFIGURACAO.subsidios);
    expect(HREF_CONFIGURACAO.codigos).toBe("/rh-exemplo/processamento-salarial?tab=configuracao&sec=codigos");
    for (const id of ["direitos", "retribuicoes", "vinculos", "calculo", "assiduidade", "desvios"]) expect(de(id)?.resolver).toBeUndefined();
    // Assiduidade e desvios: o «Tentar de novo» usa o recalcular que o separador ja tem.
    expect(de("assiduidade")?.tentarDeNovo).toBe(true);
    expect(de("desvios")?.tentarDeNovo).toBe(true);
  });

  it("os avisos das horas extra e de quem nao tem valor sao avisos, com os textos de hoje", () => {
    const passos = passosDoFecho(
      entrada({ avisos: { ...SEM_AVISOS, excessoPorDetetar: 2, horasExtraSemPermissao: 1, horasExtraEmAusenciaMin: 45, pessoasSemValor: 3 } }),
    );
    expect(passo(passos, "horas_extra").estado).toBe("aviso");
    expect(passo(passos, "horas_extra").verificacoes.map((v) => v.texto?.chave).filter(Boolean)).toEqual([
      "rhProcReal.aviso.excessoPorDetetar",
      "rhProcReal.aviso.horasExtraSemPermissao",
      "rhProcReal.aviso.horasExtraEmAusencia",
    ]);
    expect(passo(passos, "calculo").verificacoes[1]).toMatchObject({ estado: "aviso", texto: { chave: "rhProcReal.totalSemValor", valores: { n: "3" } } });
  });
});

describe("estados dos passos", () => {
  it("uma leitura ainda a carregar fica por concluir (o botao continua bloqueado pelo mesmo motivo)", () => {
    const args = { ...argsOk(), retribuicoes: "a_carregar" as const };
    expect(motivoDeBloqueioDoFecho(args)?.codigo).toBe("retribuicoes");
    const leituras = passo(passosDoFecho(entrada({ argsBloqueio: args })), "leituras");
    expect(leituras.estado).toBe("pendente");
    expect(leituras.verificacoes.find((v) => v.id === "retribuicoes")?.texto?.chave).toBe("rhProcReal.fecho.bloqueio.retribuicoes");
  });

  it("a releitura dos subsidios aparece junto dos subsidios, com o texto de hoje", () => {
    const ids = passo(passosDoFecho(entrada({ subsidiosAReler: true })), "leituras").verificacoes.map((v) => v.id);
    expect(ids).toEqual(["direitos", "retribuicoes", "codigos", "regras", "subsidios", "subsidiosAReler", "vinculos"]);
    const v = passo(passosDoFecho(entrada({ subsidiosAReler: true })), "leituras").verificacoes[5];
    expect(v.texto?.chave).toBe("rhProcReal.fecho.bloqueio.subsidiosAReler");
  });

  it("periodo por abrir: o passo 1 esta por concluir (nao e um bloqueio); aberto esta concluido", () => {
    expect(passo(passosDoFecho(entrada({ periodo: null })), "periodo").estado).toBe("pendente");
    expect(passo(passosDoFecho(entrada()), "periodo").estado).toBe("ok");
  });

  it("comparar nunca bloqueia: por concluir ate se marcar como revista", () => {
    expect(passo(passosDoFecho(entrada()), "comparar").estado).toBe("pendente");
    expect(passo(passosDoFecho(entrada({ comparacaoRevista: true })), "comparar").estado).toBe("ok");
  });

  it("periodo fechado: os 8 passos concluidos, mesmo que as leituras de agora falhem", () => {
    const passos = passosDoFecho(entrada({ periodo: { estado: "fechado" }, argsBloqueio: comFalhas(...ORDEM_DOS_BLOQUEIOS) }));
    expect(progressoDoFecho(passos)).toEqual({ ok: 8, total: 8, bloqueios: 0, pendentes: 0 });
  });
});
