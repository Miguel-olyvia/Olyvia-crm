/**
 * Lote C, item 10: as leituras DA ORGANIZACAO do relatorio mensal (tipos de ausencia, feriados, `schedule_settings`) sao iguais
 * para todas as pessoas. Com N relatorios montados ao mesmo tempo (a recolha do Processamento/Custos/CG monta um por pessoa),
 * cada uma dessas leituras faz-se UMA vez; as leituras por pessoa ficam como estavam.
 *
 * Os resultados por pessoa (dias, totais, estados) sao comparados com um snapshot gerado pela VERSAO ANTIGA do hook (antes do
 * cache), com e sem `QueryClientProvider`, e incluem o primeiro estado «pronto» de cada pessoa: o calculo nao pode ver valores
 * intermedios diferentes.
 *
 * Supabase simulado. Nada toca em base nenhuma.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHash } from "node:crypto";

const ORG = "org-activa";
const N = 20;
const PESSOAS = Array.from({ length: N }, (_, k) => `p${String(k).padStart(2, "0")}`);

let tabelas: Record<string, Array<Record<string, unknown>>> = {};
let errosPorTabela: Record<string, unknown> = {};
let chamadasFrom: Record<string, number> = {};

function buildChain(table: string) {
  chamadasFrom[table] = (chamadasFrom[table] ?? 0) + 1;
  const filtros: Array<[string, unknown]> = [];
  const chain: any = {
    select: () => chain,
    eq: (coluna: string, valor: unknown) => {
      filtros.push([coluna, valor]);
      return chain;
    },
    gte: () => chain,
    lte: () => chain,
    order: () => chain,
    then: (onFulfilled: any, onRejected: any) => {
      if (errosPorTabela[table]) return Promise.resolve({ data: null, error: errosPorTabela[table] }).then(onFulfilled, onRejected);
      const linhas = (tabelas[table] ?? []).filter((linha) =>
        filtros.every(([coluna, valor]) => coluna === "organization_id" || !(coluna in linha) || linha[coluna] === valor),
      );
      return Promise.resolve({ data: linhas, error: null }).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => buildChain(table),
    rpc: () => Promise.resolve({ data: null, error: null }),
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => ({ activeCompany: { id: ORG, name: "Nike" }, companies: [] }),
}));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: vi.fn() }));

import { useRelatorioAssiduidadeMensal } from "@/hooks/useRelatorioAssiduidadeMensal";
import { limparMargemPartilhada } from "@/lib/hr/desviosRpc";

const ANO = 2026;
const MES = 8; // 0-11: Setembro

function dadosDaOrganizacao() {
  const planeado: Array<Record<string, unknown>> = [];
  const realizado: Array<Record<string, unknown>> = [];
  const faltas: Array<Record<string, unknown>> = [];
  const ausencias: Array<Record<string, unknown>> = [];
  PESSOAS.forEach((pessoa, k) => {
    const base = { pessoa_id: pessoa, organization_id: ORG, vinculo_id: null, local_id: null };
    for (let dia = 1; dia <= (k % 3 === 0 ? 6 : 5); dia++) {
      for (const [ordem, ini, fim] of [[0, "09:00", "13:00"], [1, "14:00", "18:00"]] as const) {
        planeado.push({
          ...base, id: `pl-${pessoa}-${dia}-${ordem}`, dia_semana: dia, data: null, hora_inicio: ini, hora_fim: fim, nao_trabalha: false,
          ordem, valido_de: null, valido_ate: null, notas: null, corrige_horario_id: null, correccao_motivo: null,
          corrigido_por_anew_user_id: null, corrigido_por_pessoa_id: null,
        });
      }
    }
    // Dias uteis de 1 a 15 de Setembro de 2026 (dia 1 e terca).
    for (let d = 1; d <= 15; d++) {
      const iso = `2026-09-${String(d).padStart(2, "0")}`;
      const semana = new Date(2026, 8, d).getDay();
      if (semana === 0 || semana === 6) continue;
      if (d === 7 && k % 4 !== 0) continue; // feriado: so alguns trabalham
      if ((d === 9 && k % 5 === 0) || (d === 10 && k % 2 === 1) || (d === 11 && k % 7 === 0) || (d === 14 && k % 6 === 0)) continue;
      const fim2 = k % 2 === 0 ? "18:00" : "17:30";
      const blocos: Array<[string, string, number]> = [["09:00", "13:00", 240], ["14:00", fim2, k % 2 === 0 ? 240 : 210]];
      if (k % 4 === 1 && d === 3) blocos.push(["19:00", "22:30", 210]); // horas a mais, entrando na noite
      blocos.forEach(([ini, fim, minutos], n) => {
        realizado.push({
          ...base, id: `r-${pessoa}-${d}-${n}`, planeado_id: null, data: iso, hora_inicio: ini, hora_fim: fim, minutos,
          origem: "picagem", estado: "fechado", validado_por: null, validado_em: null, motivo_rejeicao: null, notas: null,
          corrige_realizado_id: null, correccao_motivo: null, corrigido_por_pessoa_id: null, deleted_at: null,
        });
      });
    }
    if (k % 5 === 0) {
      faltas.push({
        ...base, id: `f-${pessoa}`, data: "2026-09-09", planeado_id: null, hora_inicio: "09:00", hora_fim: "18:00", minutos: 480,
        motivo_codigo: "ausencia_nao_comunicada", justificacao_estado: k % 10 === 0 ? "justificada" : "sem_justificacao",
        justificada: k % 10 === 0, remunerada: k % 10 === 0, desconta_saldo: false, justificacao_decidida_por: null,
        justificacao_decidida_em: null, justificacao_motivo: null, ausencia_dia_id: null, corrige_falta_id: null,
        correccao_motivo: null, estado: "activa", anulado_em: null, anulacao_motivo: null, created_at: "2026-09-09T18:00:00Z",
      });
    }
    const ausencia = (data: string, tipo: string, fraccao: number) => ({
      id: `ad-${pessoa}-${data}`, pedido_id: `ped-${pessoa}`, pessoa_id: pessoa, organization_id: ORG, tipo_id: tipo, data,
      fraccao_dia: fraccao, conta_saldo: true, e_feriado: false, e_fim_semana: false, periodo_inicio: data, estado: "aprovado",
    });
    if (k % 2 === 1) ausencias.push(ausencia("2026-09-10", "t-ferias", 1));
    if (k % 7 === 0) ausencias.push(ausencia("2026-09-11", "t-doenca", 1));
    if (k % 6 === 0) ausencias.push(ausencia("2026-09-14", "t-consulta", 0.5));
  });
  return {
    pessoas_horario_planeado: planeado,
    pessoas_horario_realizado: realizado,
    pessoas_faltas: faltas,
    pessoas_ausencias_dias: ausencias,
    hr_obras_horas: [],
    hr_ausencias_tipos: [
      { id: "t-ferias", organization_id: ORG, codigo: "ferias", nome: "Ferias", categoria: "ferias", remunerada: true },
      { id: "t-doenca", organization_id: ORG, codigo: "doenca", nome: "Doenca", categoria: "doenca", remunerada: false },
      { id: "t-consulta", organization_id: ORG, codigo: "consulta", nome: "Consulta", categoria: "doenca", remunerada: true },
    ],
    schedule_holidays: [
      { holiday_date: "2026-09-07", is_recurring: false },
      { holiday_date: "2020-12-25", is_recurring: true },
    ],
    schedule_settings: [{ timezone: "Europe/Lisbon" }],
  };
}

/**
 * O que o calculo le de cada relatorio (sem as funcoes). Os `dias` (31 por pessoa) entram por uma impressao digital (sha256 do
 * JSON) para o snapshot ficar legivel; os totais e os estados entram por extenso.
 */
function oQueOCalculoLe(r: Record<string, unknown>): Record<string, unknown> & { diasSha256: string; numDias: number } {
  const { dias, ...resto } = Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v !== "function"));
  return { ...resto, diasSha256: createHash("sha256").update(JSON.stringify(dias)).digest("hex"), numDias: (dias as unknown[]).length };
}

/** O QueryClient com as opcoes da app (App.tsx): `retry: 1` e `staleTime` de 5 min por omissao. */
function clienteDaApp() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 5 * 60 * 1000, gcTime: 10 * 60 * 1000, refetchOnWindowFocus: false, retry: 1 } },
  });
}

function comProvider(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
}

/** Monta os N relatorios ao mesmo tempo (como a recolha) e guarda o primeiro estado «pronto» de cada pessoa. */
async function montarTodos(wrapper?: (p: { children: ReactNode }) => ReturnType<typeof createElement>) {
  const primeiros: Array<Record<string, unknown> | undefined> = new Array(N).fill(undefined);
  const hook = renderHook(
    () => {
      const relatorios = PESSOAS.map((pessoa) => useRelatorioAssiduidadeMensal(pessoa, ANO, MES));
      relatorios.forEach((r, i) => {
        if (!r.loading && !primeiros[i]) primeiros[i] = oQueOCalculoLe(r as unknown as Record<string, unknown>);
      });
      return relatorios;
    },
    wrapper ? { wrapper } : undefined,
  );
  await waitFor(() => expect(hook.result.current.every((r) => !r.loading)).toBe(true));
  const finais = hook.result.current.map((r) => oQueOCalculoLe(r as unknown as Record<string, unknown>));
  return { hook, primeiros, finais };
}

describe("useRelatorioAssiduidadeMensal — leituras da organizacao partilhadas", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-16T12:00:00"));
    tabelas = dadosDaOrganizacao();
    errosPorTabela = {};
    chamadasFrom = {};
    limparMargemPartilhada();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resultados por pessoa iguais aos da versao antiga (com o QueryClient da app)", async () => {
    const { primeiros, finais } = await montarTodos(comProvider(clienteDaApp()));
    // O primeiro estado pronto de cada pessoa ja e o final: nada de valores intermedios.
    expect(primeiros).toEqual(finais);
    expect(finais).toMatchSnapshot();
  });

  it("resultados por pessoa iguais aos da versao antiga (sem QueryClientProvider)", async () => {
    const { primeiros, finais } = await montarTodos();
    expect(primeiros).toEqual(finais);
    expect(finais).toMatchSnapshot();
  });

  const DA_ORGANIZACAO = ["hr_ausencias_tipos", "schedule_holidays", "schedule_settings"];
  const POR_PESSOA = ["pessoas_horario_realizado", "pessoas_faltas", "pessoas_horario_planeado", "pessoas_ausencias_dias", "hr_obras_horas"];

  it(`${N} pessoas: cada leitura da organizacao faz-se 1 vez; as por pessoa ${N} vezes (como antes)`, async () => {
    await montarTodos(comProvider(clienteDaApp()));
    for (const tabela of DA_ORGANIZACAO) expect(chamadasFrom[tabela], tabela).toBe(1);
    for (const tabela of POR_PESSOA) expect(chamadasFrom[tabela], tabela).toBe(N);
  });

  it("sem provider le como antes: cada leitura da organizacao uma vez por pessoa", async () => {
    await montarTodos();
    for (const tabela of DA_ORGANIZACAO) expect(chamadasFrom[tabela], tabela).toBe(N);
  });

  it("dentro da validade, voltar a montar a recolha nao volta a pedir as leituras da organizacao; depois dela, pede", async () => {
    const client = clienteDaApp();
    const primeira = await montarTodos(comProvider(client));
    primeira.hook.unmount();
    await montarTodos(comProvider(client));
    for (const tabela of DA_ORGANIZACAO) expect(chamadasFrom[tabela], tabela).toBe(1);

    vi.setSystemTime(new Date("2026-09-16T12:00:31"));
    await montarTodos(comProvider(client));
    for (const tabela of DA_ORGANIZACAO) expect(chamadasFrom[tabela], tabela).toBe(2);
  });

  it("uma recusa por permissao fica marcada em cada pessoa como antes, sem novas tentativas e sem ficar em cache", async () => {
    errosPorTabela.hr_ausencias_tipos = { code: "42501", message: "permission denied" };
    errosPorTabela.schedule_holidays = { code: "42501", message: "permission denied" };
    const client = clienteDaApp();
    const { hook, finais } = await montarTodos(comProvider(client));
    expect(finais.every((r) => r.tiposRecusados === true && r.feriadosRecusados === true && r.erro === false)).toBe(true);
    // `retry: 1` da app nao se aplica: um pedido so, partilhado.
    expect(chamadasFrom.hr_ausencias_tipos).toBe(1);
    expect(chamadasFrom.schedule_holidays).toBe(1);
    hook.unmount();

    // A recusa nao ficou guardada: a proxima montagem volta a perguntar e ja le.
    errosPorTabela = {};
    const depois = await montarTodos(comProvider(client));
    expect(chamadasFrom.hr_ausencias_tipos).toBe(2);
    expect(depois.finais.every((r) => r.tiposRecusados === false && r.feriadosRecusados === false)).toBe(true);
  });

  it("uma falha (nao permissao) numa leitura da organizacao da erro em todas as pessoas, como antes, e nao fica em cache", async () => {
    errosPorTabela.schedule_settings = { code: "57014", message: "statement timeout" };
    const client = clienteDaApp();
    const { hook, finais } = await montarTodos(comProvider(client));
    expect(finais.every((r) => r.erro === true)).toBe(true);
    expect(chamadasFrom.schedule_settings).toBe(1);
    hook.unmount();

    errosPorTabela = {};
    const depois = await montarTodos(comProvider(client));
    expect(chamadasFrom.schedule_settings).toBe(2);
    expect(depois.finais.every((r) => r.erro === false)).toBe(true);
  });

  it("os mesmos estados de falha com e sem provider (o comportamento de erro nao muda)", async () => {
    errosPorTabela.hr_ausencias_tipos = { code: "42501", message: "permission denied" };
    errosPorTabela.schedule_settings = { code: "57014", message: "statement timeout" };
    const sem = await montarTodos();
    sem.hook.unmount();
    limparMargemPartilhada();
    const com = await montarTodos(comProvider(clienteDaApp()));
    expect(com.finais).toEqual(sem.finais);
  });
});
