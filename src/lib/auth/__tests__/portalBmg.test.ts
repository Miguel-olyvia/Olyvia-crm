// temAcessoPortalBmg (lib/auth/portalBmg.ts): o /auth manda para /portal-edificio a conta sem perfil que é cliente ou prospect do
// portal BMG (acesso = true) e, desde a F2d, também o prospect cuja proposta já não está visível (estado «sem_proposta»), para ver a
// mensagem em vez do /home do CRM. Tudo o resto (sem acesso, revogado, erro, função inexistente) continua a dar «não».
import { beforeEach, describe, expect, it, vi } from "vitest";

const est = vi.hoisted(() => ({ r: { data: null as unknown, error: null as unknown } as { data: unknown; error: unknown } | Error }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => (est.r instanceof Error ? Promise.reject(est.r) : Promise.resolve(est.r)) },
}));
import { temAcessoPortalBmg } from "../portalBmg";

beforeEach(() => { est.r = { data: null, error: null }; });

describe("temAcessoPortalBmg", () => {
  it.each([
    [{ acesso: true, tipo: "cliente", edificios: [{ id: "e1" }] }, true],
    [{ acesso: true, tipo: "prospect", edificios: [], propostas: [{ publicacao_id: "p1" }] }, true],
    [{ acesso: false, estado: "sem_proposta" }, true],
    [{ acesso: false, estado: "revogado" }, false],
    [{ acesso: false, estado: "suspenso" }, false],
    [{ acesso: false, estado: null }, false],
    [null, false],
  ])("%j → %s", async (data, esperado) => {
    est.r = { data, error: null };
    await expect(temAcessoPortalBmg()).resolves.toBe(esperado);
  });

  it("erro da RPC ou de rede → false", async () => {
    est.r = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    await expect(temAcessoPortalBmg()).resolves.toBe(false);
    est.r = new Error("Failed to fetch");
    await expect(temAcessoPortalBmg()).resolves.toBe(false);
  });
});
