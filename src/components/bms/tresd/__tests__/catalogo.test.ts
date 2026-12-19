import { describe, expect, it } from "vitest";
import { CATEGORIAS, MODELOS, modeloDoAtivo, modeloPorId, procurarModelos, type PecaModelo } from "../catalogo";
import { MEDIDAS } from "../regrasPlanta";
import { MODELOS_GLB, modeloGlbPorId } from "../modelosGlb";

/** Os 33 ids que já existiam antes do redesenho (estão gravados em plantas): nunca podem desaparecer. */
const IDS_ANTIGOS = [
  "secretaria", "cadeira", "mesa_reuniao", "armario", "estante", "impressora", "quadro_branco", "balcao_rececao",
  "sofa", "poltrona", "mesa_centro", "mesa_refeicao", "bancada_copa", "frigorifico", "maquina_cafe", "planta",
  "sanita", "lavatorio", "duche", "secador_maos",
  "cama", "mesa_cabeceira", "roupeiro",
  "escadas", "carrinho_limpeza", "caixote", "bastidor", "palete",
  "estacionamento", "carro", "arvore", "canteiro", "banco_jardim",
];

const FOLGA = 0.001;

/** Meia largura (x) e meia profundidade (z) da caixa que envolve a peça já rodada. */
function meiaPegada(pc: PecaModelo): { mx: number; mz: number } {
  const r = ((pc.ry ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { mx: (pc.l * c + pc.p * s) / 2, mz: (pc.l * s + pc.p * c) / 2 };
}

describe("catálogo de modelos", () => {
  it("tem pelo menos 200 modelos (peças e ficheiros), todos com id único", () => {
    expect(MODELOS.length).toBeGreaterThanOrEqual(200);
    expect(new Set(MODELOS.map((m) => m.id)).size).toBe(MODELOS.length);
  });

  it("mantém os 33 ids antigos", () => {
    expect(IDS_ANTIGOS).toHaveLength(33);
    for (const id of IDS_ANTIGOS) expect(modeloPorId(id), id).toBeDefined();
  });

  it("todas as categorias têm modelos e todos os modelos têm uma categoria conhecida", () => {
    const ids = new Set(CATEGORIAS.map((c) => c.id));
    for (const c of CATEGORIAS) expect(MODELOS.some((m) => m.categoria === c.id), c.id).toBe(true);
    for (const m of MODELOS) expect(ids.has(m.categoria), m.id).toBe(true);
  });

  it("medidas positivas, nome, peças e tags em minúsculas sem acentos", () => {
    for (const m of MODELOS) {
      expect(m.nome.trim(), m.id).not.toBe("");
      expect(m.larg, m.id).toBeGreaterThan(0);
      expect(m.prof, m.id).toBeGreaterThan(0);
      expect(m.alt, m.id).toBeGreaterThan(0);
      expect(m.pecas.length, m.id).toBeGreaterThan(0);
      expect(m.tags?.length ?? 0, m.id).toBeGreaterThan(0);
      for (const t of m.tags ?? []) expect(t, `${m.id}: ${t}`).toMatch(/^[a-z0-9 -]+$/);
      for (const pc of m.pecas) {
        expect(pc.l, m.id).toBeGreaterThan(0);
        expect(pc.a, m.id).toBeGreaterThan(0);
        expect(pc.p, m.id).toBeGreaterThan(0);
        expect(pc.y, m.id).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("cada peça cabe na pegada e na altura do modelo (com a caixa rodada quando tem ry)", () => {
    const fora: string[] = [];
    for (const m of MODELOS) {
      m.pecas.forEach((pc, i) => {
        const { mx, mz } = meiaPegada(pc);
        const onde = `${m.id} peça ${i}`;
        if (Math.abs(pc.x) + mx > m.larg / 2 + FOLGA) fora.push(`${onde} sai em x`);
        if (Math.abs(pc.z) + mz > m.prof / 2 + FOLGA) fora.push(`${onde} sai em z`);
        if (pc.y + pc.a > m.alt + FOLGA) fora.push(`${onde} passa a altura`);
      });
    }
    expect(fora).toEqual([]);
  });

  it("as cores são hex válido e os acabamentos conhecidos", () => {
    for (const m of MODELOS) {
      for (const pc of m.pecas) {
        expect(pc.cor, m.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
        if (pc.mat) expect(["mate", "metal", "vidro", "luz"], m.id).toContain(pc.mat);
      }
    }
  });

  it("os tapetes são rasos e há modelos que se encostam à parede", () => {
    for (const m of MODELOS.filter((x) => x.tapete)) expect(m.alt, m.id).toBeLessThanOrEqual(0.05);
    expect(MODELOS.some((m) => m.encosto === "parede")).toBe(true);
  });

  // 18/12: dantes as medidas eram iguais às de MEDIDAS; com os modelos em ficheiro (feitos à medida real do objeto) basta que CAIBAM:
  // a planta reserva o lugar de MEDIDAS e o desenho fica lá dentro.
  it("cada forma de ativo tem um modelo técnico que cabe nas medidas de MEDIDAS, de preferência com ficheiro", () => {
    for (const [forma, med] of Object.entries(MEDIDAS)) {
      const m = modeloDoAtivo(forma);
      expect(m, forma).toBeDefined();
      expect(m?.categoria, forma).toBe("tecnico");
      expect(m!.larg, forma).toBeLessThanOrEqual(med.larg + FOLGA);
      expect(m!.prof, forma).toBeLessThanOrEqual(med.prof + FOLGA);
      expect(m!.alt, forma).toBeLessThanOrEqual(med.alt + FOLGA);
      if (MODELOS.some((x) => x.forma === forma && x.glb)) expect(m?.glb, forma).toBeDefined();
    }
  });

  it("os modelos com ficheiro: o ficheiro existe, as medidas são as dele e a base dos pendurados conta para a altura", () => {
    for (const m of MODELOS.filter((x) => x.glb)) {
      const g = modeloGlbPorId(m.glb!);
      expect(g, m.id).toBeDefined();
      const k = m.escalaGlb ?? 1;
      expect(k, m.id).toBeGreaterThan(0.5);
      expect(k, m.id).toBeLessThanOrEqual(1);
      expect(Math.abs(m.larg - g!.larg * k), m.id).toBeLessThanOrEqual(0.006);
      expect(Math.abs(m.prof - g!.prof * k), m.id).toBeLessThanOrEqual(0.006);
      expect(Math.abs(m.alt - ((g!.elev ?? 0) + g!.alt * k)), m.id).toBeLessThanOrEqual(0.006);
      expect(m.elev, m.id).toBe(g!.elev);
    }
    // todo o modelo em ficheiro está no catálogo: com o seu id ou no lugar do modelo que substitui
    for (const g of MODELOS_GLB) expect(modeloPorId(g.substitui ?? g.id)?.glb, g.id).toBe(g.id);
  });

  it("os ocultos resolvem-se pelo id mas não aparecem na pesquisa", () => {
    const ocultos = MODELOS.filter((m) => m.oculto);
    expect(ocultos.length).toBeGreaterThan(0);
    const vistos = new Set(procurarModelos("", null).map((m) => m.id));
    for (const m of ocultos) {
      expect(modeloPorId(m.id), m.id).toBe(m);
      expect(vistos.has(m.id), m.id).toBe(false);
      expect(procurarModelos(m.nome, null).map((x) => x.id), m.id).not.toContain(m.id);
    }
  });

  it("a pesquisa encontra por nome, por tag, sem acentos e com várias palavras", () => {
    const ids = (t: string, c: Parameters<typeof procurarModelos>[1] = null) => procurarModelos(t, c).map((m) => m.id);
    expect(ids("Secretária")).toContain("secretaria");
    expect(ids("secretaria")).toContain("secretaria");
    expect(ids("ar condicionado")).toEqual(expect.arrayContaining(["avac", "split_parede"]));
    expect(ids("wc")).toContain("sanita");
    expect(ids("lixo")).toContain("caixote");
    expect(ids("frigorífico")).toContain("frigorifico");
    expect(ids("mesa reuniao")).toContain("mesa_reuniao");
    expect(ids("mesa reuniao")).not.toContain("sofa");
    expect(ids("carro vermelho")).toEqual(["carro_vermelho"]);
    expect(ids("nada que exista xyz")).toEqual([]);
    expect(ids("", "wc").every((id) => modeloPorId(id)?.categoria === "wc")).toBe(true);
    expect(ids("", null)).toHaveLength(MODELOS.filter((m) => !m.oculto).length);
  });

  it("a pesquisa põe primeiro os nomes que começam pelo texto", () => {
    const r = procurarModelos("mesa", null);
    const primeiroSemComeco = r.findIndex((m) => !m.nome.toLowerCase().startsWith("mesa"));
    const ultimoComComeco = r.map((m) => m.nome.toLowerCase().startsWith("mesa")).lastIndexOf(true);
    expect(ultimoComComeco).toBeGreaterThanOrEqual(0);
    if (primeiroSemComeco >= 0) expect(ultimoComComeco).toBeLessThan(primeiroSemComeco);
  });
});
