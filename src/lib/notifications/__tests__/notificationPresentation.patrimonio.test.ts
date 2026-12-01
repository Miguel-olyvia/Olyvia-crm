// P8 dos Ativos: os alertas do património chegam ao sino com o tipo `patrimonio_<marco>` e o entity_type `patrimonio_<licenca|viatura|ativo|pessoa>`. A base já grava a ligação
// (`link`), que manda sempre; sem ela (uma notificação antiga, ou apagada à mão) o sino ainda sabe para onde levar: o separador certo dos Ativos, ou o ativo.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { getNotificationRoute } from "../notificationPresentation";

const rota = (n: Record<string, unknown>) => getNotificationRoute({ link: null, action_config: null, entity_id: null, ...n } as never);

describe("getNotificationRoute: alertas do património", () => {
  it("a ligação gravada pela base manda sempre", async () => {
    expect(await rota({ type: "patrimonio_renovacao_15", entity_type: "patrimonio_licenca", link: "/ativos?aba=licencas" })).toBe("/ativos?aba=licencas");
  });

  it("sem ligação, uma licença leva ao separador das licenças e uma viatura à lista de viaturas da Frota (quem as gere tem fleet.manage, não necessariamente ativos.view)", async () => {
    expect(await rota({ type: "patrimonio_renovacao_60", entity_type: "patrimonio_licenca", entity_id: "L1" })).toBe("/ativos?aba=licencas");
    expect(await rota({ type: "patrimonio_viatura_fim_90", entity_type: "patrimonio_viatura", entity_id: "V1" })).toBe("/frota/viaturas");
  });

  it("sem ligação, quem saiu leva à ficha da pessoa no RH (onde se vêem os itens por devolver), e sem identificador ao separador das saídas", async () => {
    expect(await rota({ type: "patrimonio_inativo_semanal", entity_type: "patrimonio_pessoa", entity_id: "P1" })).toBe("/rh-exemplo/pessoas/P1");
    expect(await rota({ type: "patrimonio_inativo_semanal", entity_type: "patrimonio_pessoa" })).toBe("/ativos?aba=saidas");
  });

  it("sem ligação, um ativo abre o próprio ativo (?ativo=), e sem identificador vai à lista", async () => {
    expect(await rota({ type: "patrimonio_garantia_30", entity_type: "patrimonio_ativo", entity_id: "A1" })).toBe("/ativos?ativo=A1");
    expect(await rota({ type: "patrimonio_garantia_30", entity_type: "patrimonio_ativo" })).toBe("/ativos");
  });

  it("um tipo patrimonio_* com entidade desconhecida cai na lista dos ativos, nunca em nada", async () => {
    expect(await rota({ type: "patrimonio_seguro_30", entity_type: "outra" })).toBe("/ativos");
    expect(await rota({ type: "patrimonio_seguro_30", entity_type: null })).toBe("/ativos");
  });

  it("as outras notificações ficam como estavam", async () => {
    expect(await rota({ type: "quote_x", entity_type: "quote", entity_id: "Q1" })).toBe("/quotes?open=Q1");
    expect(await rota({ type: "x", entity_type: "proposal" })).toBe("/proposals");
    expect(await rota({ type: "x", entity_type: null })).toBeNull();
  });
});
