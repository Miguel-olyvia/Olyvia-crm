import { describe, expect, it, vi } from "vitest";
import {
  CHAVE_LOGIN, CHAVE_PENDENTES, DESLIGADO_MS, PARADO_MS, Registador, dispositivoDoEcra, lerEstadoRegisto, paginaDaRota,
  type Armazem, type Visita,
} from "./registo";

function montar(inicio = 1_000_000) {
  let t = inicio;
  const mem = new Map<string, string>();
  const armazem: Armazem = { ler: (k) => mem.get(k) ?? null, gravar: (k, v) => void mem.set(k, v), apagar: (k) => void mem.delete(k) };
  const envios: { lote: Visita[]; aoSair: boolean }[] = [];
  type Resposta = { ligado: boolean } | { erro: string } | null;
  let resposta: Resposta = { ligado: true };
  const enviar = vi.fn(async (lote: Visita[], aoSair: boolean) => { envios.push({ lote, aoSair }); return resposta; });
  const reg = new Registador(() => t, armazem, enviar);
  return {
    reg, mem, envios, enviar, armazem,
    passa: (ms: number) => { t += ms; },
    responder: (r: Resposta) => { resposta = r; },
  };
}

describe("paginaDaRota", () => {
  it("tira os ids e fica só com os parâmetros do ecrã", () => {
    expect(paginaDaRota("/pessoas/3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f", "")).toBe("/pessoas/:id");
    expect(paginaDaRota("/negocios", "?vista=operacoes&obra=1050&negocio=12")).toBe("/negocios?vista=operacoes");
    expect(paginaDaRota("/obras/1050/plano", "")).toBe("/obras/:id/plano");
    expect(paginaDaRota("/x/ana%40mudelar.pt", "")).toBe("/x/:id");
    expect(paginaDaRota("/", "")).toBe("/");
    expect(paginaDaRota("/utilizadores-perfis", "?aba=acessos")).toBe("/utilizadores-perfis?aba=acessos");
  });
  it("telemóvel abaixo de 768 px", () => {
    expect(dispositivoDoEcra(375)).toBe("telemovel");
    expect(dispositivoDoEcra(1280)).toBe("desktop");
  });
});

describe("Registador", () => {
  it("conta o tempo à vista e manda num só lote", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(20_000); m.reg.interacao();
    m.passa(20_000);
    m.reg.pagina("/catalogo", "org1", "desktop");
    m.passa(10_000);
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(1);
    const [a, b] = m.envios[0].lote;
    expect(a.pagina).toBe("/negocios");
    expect(a.segundos).toBe(40);
    expect(b.pagina).toBe("/catalogo");
    expect(b.segundos).toBe(10);
    expect(a.entrada).toBe(b.entrada);
  });

  it("com o separador escondido não conta", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(30_000);
    m.reg.visibilidade(false);
    m.passa(10 * 60_000); // dez minutos escondido
    m.reg.visibilidade(true);
    m.passa(5_000);
    expect(m.reg.segundosAtuais()).toBe(35);
  });

  it("parado mais de 2 minutos deixa de contar, e volta a contar com o uso", () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(10 * 60_000); // dez minutos sem tocar em nada
    expect(m.reg.segundosAtuais()).toBe(PARADO_MS / 1000);
    m.reg.interacao();
    m.passa(30_000);
    expect(m.reg.segundosAtuais()).toBe(PARADO_MS / 1000 + 30);
  });

  it("não volta a mandar o que não mudou, e manda a mesma visita com mais tempo", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(15_000);
    await m.reg.enviarAgora();
    await m.reg.enviarAgora(); // nada de novo
    expect(m.enviar).toHaveBeenCalledTimes(1);
    m.passa(15_000);
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(2);
    expect(m.envios[1].lote).toHaveLength(1);
    expect(m.envios[1].lote[0].id).toBe(m.envios[0].lote[0].id);
    expect(m.envios[1].lote[0].segundos).toBe(30);
  });

  it("um envio que falha fica guardado e vai no próximo", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(10_000);
    m.reg.pagina("/catalogo", "org1", "desktop");
    m.responder(null);
    await m.reg.enviarAgora();
    expect(m.mem.get(CHAVE_PENDENTES)).toBeTruthy();
    m.responder({ ligado: true });
    m.passa(5_000);
    await m.reg.enviarAgora();
    expect(m.envios[1].lote.map((v) => v.pagina)).toEqual(["/negocios", "/catalogo"]);
    expect(m.mem.get(CHAVE_PENDENTES)).toBeUndefined();
  });

  it("empresa desligada: deixa de juntar e de mandar", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(10_000);
    m.responder({ ligado: false });
    await m.reg.enviarAgora();
    m.reg.pagina("/catalogo", "org1", "desktop");
    m.passa(60_000);
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(1);
    // outra empresa continua
    m.reg.pagina("/catalogo", "org2", "desktop");
    m.passa(5_000);
    m.responder({ ligado: true });
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(2);
    expect(m.envios[1].lote[0].org).toBe("org2");
  });

  it("empresa ligada entretanto: passada a espera volta a contar sem mudar de página (o caso do Miguel, 14/12)", async () => {
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(10_000);
    m.responder({ ligado: false });
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(1);
    expect(DESLIGADO_MS).toBeLessThanOrEqual(5 * 60 * 1000);
    m.passa(DESLIGADO_MS + 1_000);
    m.responder({ ligado: true });
    m.reg.interacao();
    m.passa(20_000);
    await m.reg.enviarAgora();
    expect(m.enviar).toHaveBeenCalledTimes(2);
    expect(m.envios[1].lote).toHaveLength(1);
    expect(m.envios[1].lote[0]).toMatchObject({ pagina: "/negocios", org: "org1", segundos: 20 });
  });

  it("um envio que falha deixa de ser silencioso: fica no estado (desde quando e porquê) e na consola", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = montar();
    m.reg.pagina("/negocios", "org1", "desktop");
    m.passa(10_000);
    m.responder({ erro: "HTTP 401: JWT expired" });
    await m.reg.enviarAgora();
    const e1 = lerEstadoRegisto(m.armazem);
    expect(e1.erro?.motivo).toContain("401");
    expect(aviso).toHaveBeenCalled();
    m.passa(60_000);
    m.responder(null);
    await m.reg.enviarAgora();
    const e2 = lerEstadoRegisto(m.armazem);
    expect(e2.erro?.desde).toBe(e1.erro?.desde);
    expect(e2.erro?.motivo).toBe("sem resposta da base");
    m.responder({ ligado: true });
    m.passa(5_000);
    await m.reg.enviarAgora();
    const e3 = lerEstadoRegisto(m.armazem);
    expect(e3.erro).toBeUndefined();
    expect(e3.ok).toBeGreaterThan(0);
    aviso.mockRestore();
  });

  it("depois do login a primeira página fica marcada e começa outra entrada", async () => {
    const m = montar();
    m.reg.pagina("/home", "org1", "telemovel");
    m.passa(5_000);
    m.mem.set(CHAVE_LOGIN, String(1_000_000 + 5_000));
    m.reg.pagina("/negocios", "org1", "telemovel");
    m.passa(5_000);
    await m.reg.enviarAgora();
    const [a, b] = m.envios[0].lote;
    expect(a.login).toBe(false);
    expect(b.login).toBe(true);
    expect(b.entrada).not.toBe(a.entrada);
    expect(b.dispositivo).toBe("telemovel");
  });

  it("visitas de menos de um segundo não se mandam", async () => {
    const m = montar();
    m.reg.pagina("/a", "org1", "desktop");
    m.passa(300);
    m.reg.pagina("/b", "org1", "desktop");
    m.passa(2_000);
    await m.reg.enviarAgora();
    expect(m.envios[0].lote.map((v) => v.pagina)).toEqual(["/b"]);
  });
});
