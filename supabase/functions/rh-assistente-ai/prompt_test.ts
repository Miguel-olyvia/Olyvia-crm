// Run: deno test --allow-env supabase/functions/rh-assistente-ai/
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contextoServidor, hojeEmLisboa, instrucaoSistema, MAPA_APP, PROMPT_SERVIDOR } from "./prompt.ts";
import { CONHECIMENTO_LABORAL } from "./conhecimento-laboral.ts";

const DIA = new Date("2026-12-15T10:00:00Z");

Deno.test("prompt: regras duras, persona, mapa e conhecimento laboral, por esta ordem", () => {
  const i = (s: string) => PROMPT_SERVIDOR.indexOf(s);
  assert(i("Regras não negociáveis") >= 0);
  assert(i("## Como pensas e falas") > i("Regras não negociáveis"));
  assert(i("## Mapa da app") > i("## Como pensas e falas"));
  assert(i("## Conhecimento laboral") > i("## Mapa da app"));
  assert(PROMPT_SERVIDOR.includes(CONHECIMENTO_LABORAL));
  for (const t of ["NIF", "NISS", "IBAN", "DADOS DE SAÚDE", "NUNCA executas", "«0»", "Orçamentado", "**Por onde começar**"]) {
    assert(PROMPT_SERVIDOR.includes(t), t);
  }
  // «orçado» só aparece na própria regra que o proíbe
  assertEquals(PROMPT_SERVIDOR.match(/orçado/g)?.length, 1);
});

Deno.test("mapa: só caminhos /rh-exemplo/ e os 4 blocos do resumo de abertura", () => {
  const caminhos = [...MAPA_APP.matchAll(/\| (\/[^ |]+) \|/g)].map((m) => m[1]);
  assert(caminhos.length >= 20);
  for (const c of caminhos) assert(c.startsWith("/rh-exemplo/"), c);
  for (const b of ["**Fora hoje**", "**À espera de decisão**", "**Contratos a terminar**", "**Variações do mês**"]) {
    assert(PROMPT_SERVIDOR.includes(b), b);
  }
});

Deno.test("conhecimento: números-chave presentes (termo 2/4 anos, 3 renovações, 24 dias, 90/180/240, 22 dias, 175/150 h)", () => {
  for (const t of ["termo CERTO 2 anos", "termo INCERTO 4 anos", "até 3", "24 dias", "90 dias", "180 dias", "240 dias", "22 dias úteis",
    "15 de abril", "31 de outubro", "30 de abril", "175 horas", "150 horas", "40 horas", "5 faltas injustificadas seguidas ou 10 interpoladas"]) {
    assert(CONHECIMENTO_LABORAL.includes(t), t);
  }
});

Deno.test("contexto do servidor: data de Lisboa e flags", () => {
  assert(hojeEmLisboa(DIA).endsWith("(2026-12-15)"));
  // 23h30 UTC de 31/03 já é 1/04 em Lisboa (hora de verão)
  assert(hojeEmLisboa(new Date("2026-03-31T23:30:00Z")).endsWith("(2026-04-01)"));
  const sem = contextoServidor({ pode_custos: false }, DIA);
  assert(sem.includes("NÃO tem acesso a: custos"));
  assert(sem.includes("Sem acesso a custos"));
  const nada = contextoServidor(undefined, DIA);
  assert(!nada.includes("acesso a"));
  const com = contextoServidor({ pode_custos: true }, DIA);
  assert(com.includes("O ecrã indica acesso a: custos"));
});

Deno.test("instrucaoSistema: servidor → contexto → ecrã", () => {
  const s = instrucaoSistema("REGRAS DO ECRÃ", { pode_custos: false }, DIA);
  assert(s.startsWith(PROMPT_SERVIDOR));
  assert(s.indexOf("--- Contexto do servidor ---") > PROMPT_SERVIDOR.length - 1);
  assert(s.indexOf("REGRAS DO ECRÃ") > s.indexOf("--- Contexto do servidor ---"));
  assert(!instrucaoSistema(undefined, undefined, DIA).includes("Instruções do ecrã"));
});
