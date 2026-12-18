// BMLar Beta: as regras do 3D do edifício (planta inventada a partir dos ativos, posições, boneco do técnico, levantamento).
import { describe, expect, it } from "vitest";
import {
  ALTURA_PISO, CHAVE_SEM_PISO, LIMITE_AVISO_BYTES, MEDIDAS, bonecosDasTarefas, caminhoLevantamento, chaveDoPiso, dataPorExtenso, distanciaParaCaber, distanciaParaPiso, formaDoAtivo,
  gerarPlanta, horaLisboa, mimeDoFicheiro, modeloMaisRecente, nivelDoPiso, ordenarPisos, posicaoGravada, tabelaEmFalta, tamanhoLegivel, tipoLevantamentoDoFicheiro,
  type AtivoPlanta,
} from "../regrasPlanta";

let n = 0;
function ativo(p: Partial<AtivoPlanta> & { tipo: AtivoPlanta["tipo"] }): AtivoPlanta {
  n += 1;
  return {
    id: p.id ?? `id-${String(n).padStart(4, "0")}`, codigo: null, nome: `Ativo ${n}`, categoria: null, subcategoria: null, piso: null,
    espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok", ...p,
  };
}

describe("pisos", () => {
  it("lê os níveis escritos à mão", () => {
    expect(nivelDoPiso("RC")).toBe(0);
    expect(nivelDoPiso("r/c")).toBe(0);
    expect(nivelDoPiso("Rés-do-chão")).toBe(0);
    expect(nivelDoPiso("0")).toBe(0);
    expect(nivelDoPiso("Cave")).toBe(-1);
    expect(nivelDoPiso("Cave 2")).toBe(-2);
    expect(nivelDoPiso("-2")).toBe(-2);
    expect(nivelDoPiso("Piso -1")).toBe(-1);
    expect(nivelDoPiso("1.º andar")).toBe(1);
    expect(nivelDoPiso("Piso 3")).toBe(3);
    expect(nivelDoPiso("segundo")).toBe(2);
    expect(nivelDoPiso("Sobreloja")).toBe(0.5);
    expect(nivelDoPiso("Cobertura")).toBe(99);
    expect(nivelDoPiso("Ala Nascente")).toBeNull();
    expect(nivelDoPiso("  ")).toBeNull();
    expect(nivelDoPiso(null)).toBeNull();
  });

  it("ordena de baixo para cima, com texto estranho e sem piso no fim", () => {
    const pisos = ordenarPisos(["2", "RC", null, "Cave 2", "Ala B", "1", "Cave", "rc", "Ala A", "", "Cobertura"]);
    expect(pisos.map((p) => p.nome)).toEqual(["Cave 2", "Cave", "RC", "1", "2", "Cobertura", "Ala A", "Ala B", "Sem piso"]);
    expect(pisos[pisos.length - 1]!.chave).toBe(CHAVE_SEM_PISO);
  });

  it("junta o mesmo nível escrito de maneiras diferentes", () => {
    expect(chaveDoPiso("RC")).toBe(chaveDoPiso("0"));
    expect(chaveDoPiso("Ala  B")).toBe(chaveDoPiso("ala b"));
    expect(ordenarPisos(["RC", "0", "rc", "RC"]).map((p) => p.nome)).toEqual(["RC"]);
  });
});

describe("formas", () => {
  it("pela categoria", () => {
    const f = (categoria: string) => formaDoAtivo({ tipo: "equipamento", categoria, subcategoria: null, nome: "x" });
    expect(f("AVAC")).toBe("avac");
    expect(f("Ar condicionado")).toBe("avac");
    expect(f("Elevadores")).toBe("elevador");
    expect(f("Quadro elétrico")).toBe("quadro");
    expect(f("Extintor")).toBe("extintor");
    expect(f("UPS")).toBe("ups");
    expect(f("Canalização")).toBe("caixa");
    expect(formaDoAtivo({ tipo: "posto", categoria: null, subcategoria: null, nome: "Receção" })).toBe("balcao");
    expect(formaDoAtivo({ tipo: "espaco", categoria: null, subcategoria: null, nome: "Copa" })).toBe("espaco");
  });
});

describe("planta inventada", () => {
  const conjunto = () => {
    const e1 = ativo({ id: "esp-1", tipo: "espaco", piso: "RC", area_m2: 40, codigo: "E1" });
    const e2 = ativo({ id: "esp-2", tipo: "espaco", piso: "RC", codigo: "E2" }); // sem área
    const e3 = ativo({ id: "esp-3", tipo: "espaco", piso: "1", area_m2: 25, codigo: "E3" });
    const q1 = ativo({ id: "eq-1", tipo: "equipamento", piso: "RC", espaco_id: "esp-1", categoria: "AVAC", codigo: "Q1" });
    const q2 = ativo({ id: "eq-2", tipo: "equipamento", piso: "RC", categoria: "Extintor", codigo: "Q2" }); // sem espaço
    const q3 = ativo({ id: "eq-3", tipo: "equipamento", piso: null, espaco_id: "esp-3", categoria: "Quadro elétrico", codigo: "Q3" }); // piso pelo espaço
    const p1 = ativo({ id: "po-1", tipo: "posto", piso: "RC", codigo: "P1", estado: "avaria" });
    return [e1, e2, e3, q1, q2, q3, p1];
  };

  it("é determinística (e não depende da ordem de entrada)", () => {
    const a = conjunto();
    const p1 = gerarPlanta(a);
    const p2 = gerarPlanta([...a].reverse());
    expect(p2).toEqual(p1);
    expect(gerarPlanta(a)).toEqual(p1);
  });

  it("um piso por nível, de baixo para cima, e o térreo", () => {
    const p = gerarPlanta(conjunto());
    expect(p.pisos.map((x) => x.nome)).toEqual(["RC", "1"]);
    expect(p.terreo).toBe(chaveDoPiso("RC"));
    expect(p.porAtivo["eq-3"]!.piso).toBe(chaveDoPiso("1"));
  });

  it("espaço sem área fica com o tamanho por omissão", () => {
    const c = gerarPlanta(conjunto()).porAtivo["esp-2"]!;
    expect(c.larg * c.prof).toBeGreaterThan(14);
    expect(c.larg * c.prof).toBeLessThan(18);
  });

  it("equipamento com espaço fica dentro dele; sem espaço, dentro da laje junto à parede", () => {
    const p = gerarPlanta(conjunto());
    const e = p.porAtivo["esp-1"]!, q = p.porAtivo["eq-1"]!;
    expect(Math.abs(q.x - e.x)).toBeLessThan(e.larg / 2);
    expect(Math.abs(q.z - e.z)).toBeLessThan(e.prof / 2);
    const s = p.porAtivo["eq-2"]!;
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(p.largura);
    expect(s.z).toBeGreaterThan(0);
    expect(s.z).toBeLessThan(p.profundidade);
    const perto = Math.min(s.x, s.z, p.largura - s.x, p.profundidade - s.z);
    expect(perto).toBeLessThan(1);
    expect(s.automatica).toBe(true);
    expect(p.porAtivo["po-1"]!.alerta).toBe(true);
    expect(p.porAtivo["po-1"]!.forma).toBe("balcao");
  });

  it("usa a posição gravada e a provisória (null provisório = automática)", () => {
    const a = conjunto();
    a[4] = { ...a[4]!, pos_x: 3, pos_y: 1.2, pos_z: 4 };
    const p = gerarPlanta(a);
    expect(p.porAtivo["eq-2"]).toMatchObject({ x: 3, y: 1.2, z: 4, automatica: false });
    const auto = gerarPlanta(conjunto()).porAtivo["eq-2"]!;
    expect(gerarPlanta(a, { provisorias: { "eq-2": null } }).porAtivo["eq-2"]).toMatchObject({ x: auto.x, z: auto.z, automatica: true });
    expect(gerarPlanta(a, { provisorias: { "eq-2": { x: 7, z: 2 } } }).porAtivo["eq-2"]).toMatchObject({ x: 7, z: 2, y: 0, automatica: false });
    // espaço movido: o centro é o gravado
    a[0] = { ...a[0]!, pos_x: 10, pos_y: null, pos_z: 6 };
    expect(gerarPlanta(a).porAtivo["esp-1"]).toMatchObject({ x: 10, z: 6, automatica: false });
  });

  it("posição gravada só com x e z", () => {
    expect(posicaoGravada({ pos_x: 1, pos_y: null, pos_z: 2 })).toEqual({ x: 1, y: 0, z: 2 });
    expect(posicaoGravada({ pos_x: 1, pos_y: 3, pos_z: null })).toBeNull();
  });

  it("0 ativos", () => {
    const p = gerarPlanta([]);
    expect(p.pisos).toEqual([]);
    expect(p.terreo).toBeNull();
    expect(p.largura).toBeGreaterThan(0);
    expect(bonecosDasTarefas([{ id: "t", ativo_id: null, estado: "em_curso", tecnico_nome: "Rui", checkin_em: null, inicio_previsto: "2026-12-18T10:00:00Z" }], p)).toEqual([]);
  });

  it("200 ativos sem sobreposições absurdas", () => {
    const lista: AtivoPlanta[] = [];
    const pisos = ["Cave", "RC", "1", "2"];
    for (let i = 0; i < 40; i++) lista.push(ativo({ id: `e${i}`, tipo: "espaco", piso: pisos[i % 4]!, area_m2: i % 7 === 0 ? null : 8 + ((i * 13) % 60), codigo: `E${i}` }));
    for (let i = 0; i < 150; i++) lista.push(ativo({ id: `q${i}`, tipo: "equipamento", piso: pisos[i % 4]!, espaco_id: i % 3 === 0 ? null : `e${(i * 7) % 40}`, categoria: ["AVAC", "Extintor", "Quadro", "UPS", null][i % 5], codigo: `Q${i}` }));
    for (let i = 0; i < 10; i++) lista.push(ativo({ id: `p${i}`, tipo: "posto", piso: pisos[i % 4]!, codigo: `P${i}` }));
    const p = gerarPlanta(lista);
    expect(Object.keys(p.porAtivo)).toHaveLength(200);
    expect(p.largura).toBeLessThan(200);
    expect(p.profundidade).toBeLessThan(200);
    for (const piso of p.pisos) {
      const cs = piso.ids.map((id) => p.porAtivo[id]!);
      // os espaços não se sobrepõem
      const esp = cs.filter((c) => c.tipo === "espaco");
      for (let i = 0; i < esp.length; i++) for (let j = i + 1; j < esp.length; j++) {
        const a = esp[i]!, b = esp[j]!;
        const sx = Math.abs(a.x - b.x) < (a.larg + b.larg) / 2 - 0.01;
        const sz = Math.abs(a.z - b.z) < (a.prof + b.prof) / 2 - 0.01;
        expect(sx && sz).toBe(false);
      }
      // equipamentos e postos: nunca dois no mesmo ponto, e todos dentro da laje
      const outros = cs.filter((c) => c.tipo !== "espaco");
      for (const c of outros) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThanOrEqual(p.largura);
        expect(c.z).toBeGreaterThanOrEqual(0);
        expect(c.z).toBeLessThanOrEqual(p.profundidade);
      }
      for (let i = 0; i < outros.length; i++) for (let j = i + 1; j < outros.length; j++) {
        expect(Math.hypot(outros[i]!.x - outros[j]!.x, outros[i]!.z - outros[j]!.z)).toBeGreaterThan(0.3);
      }
    }
  });

  it("as medidas existem para todas as formas que não são espaço", () => {
    for (const f of ["avac", "elevador", "quadro", "extintor", "ups", "caixa", "balcao"] as const) expect(MEDIDAS[f].alt).toBeGreaterThan(0);
  });
});

describe("boneco do técnico", () => {
  const p = gerarPlanta([
    ativo({ id: "esp", tipo: "espaco", piso: "RC", area_m2: 20 }),
    ativo({ id: "eq", tipo: "equipamento", piso: "1", categoria: "AVAC" }),
  ]);
  const t = (id: string, ativo_id: string | null, extra: Partial<{ estado: "em_curso" | "concluida"; tecnico_nome: string | null; checkin_em: string | null }> = {}) => ({
    id, ativo_id, estado: "em_curso" as const, tecnico_nome: "Rui Costa", checkin_em: "2026-12-18T10:12:00Z", inicio_previsto: "2026-12-18T10:00:00Z", ...extra,
  });

  it("junto ao equipamento da tarefa, com o nome e a hora de Lisboa", () => {
    const [b] = bonecosDasTarefas([t("t1", "eq")], p);
    expect(b!.piso).toBe(chaveDoPiso("1"));
    expect(Math.hypot(b!.x - p.porAtivo.eq!.x, b!.z - p.porAtivo.eq!.z)).toBeLessThan(2);
    expect(b!.etiqueta).toBe("Rui Costa · desde as 10:12");
  });

  it("sem ativo: à entrada do piso térreo; concluída: sai", () => {
    const bs = bonecosDasTarefas([t("t1", null), t("t2", "inexistente"), t("t3", "eq", { estado: "concluida" })], p);
    expect(bs).toHaveLength(2);
    expect(bs.every((b) => b.piso === p.terreo)).toBe(true);
    expect(bs[0]!.x).not.toBe(bs[1]!.x); // lado a lado
  });

  it("sem nome nem check-in", () => {
    const [b] = bonecosDasTarefas([t("t1", "esp", { tecnico_nome: null, checkin_em: null })], p);
    expect(b!.etiqueta).toBe("Técnico · desde as 10:00");
  });

  it("hora de Lisboa no verão", () => {
    expect(horaLisboa("2026-07-01T09:05:00Z")).toBe("10:05");
  });
});

describe("levantamento", () => {
  it("tipo pelo ficheiro", () => {
    expect(tipoLevantamentoDoFicheiro("predio.glb", "")).toBe("modelo");
    expect(tipoLevantamentoDoFicheiro("x.glb", "application/octet-stream")).toBe("modelo");
    expect(mimeDoFicheiro("predio.glb", "")).toBe("model/gltf-binary");
    expect(mimeDoFicheiro("volta.MOV", "")).toBe("video/quicktime");
    expect(mimeDoFicheiro("a.avi", "video/x-msvideo")).toBeNull();
    expect(mimeDoFicheiro("a.gif", "image/gif")).toBeNull();
    expect(tipoLevantamentoDoFicheiro("volta.MOV", "")).toBe("video");
    expect(tipoLevantamentoDoFicheiro("a", "video/mp4")).toBe("video");
    expect(tipoLevantamentoDoFicheiro("a.mkv", "video/x-matroska")).toBeNull();
    expect(tipoLevantamentoDoFicheiro("fachada.HEIC", "")).toBe("foto");
    expect(tipoLevantamentoDoFicheiro("a", "image/jpeg")).toBe("foto");
    expect(tipoLevantamentoDoFicheiro("notas.pdf", "application/pdf")).toBeNull();
  });

  it("o modelo mais recente", () => {
    const l = [
      { id: "a", tipo: "modelo" as const, created_at: "2026-12-10T10:00:00Z" },
      { id: "b", tipo: "video" as const, created_at: "2026-12-19T10:00:00Z" },
      { id: "c", tipo: "modelo" as const, created_at: "2026-12-18T10:00:00Z" },
    ];
    expect(modeloMaisRecente(l)!.id).toBe("c");
    expect(modeloMaisRecente([])).toBeNull();
    expect(modeloMaisRecente(undefined)).toBeNull();
  });

  it("tamanho, data e caminho", () => {
    expect(tamanhoLegivel(LIMITE_AVISO_BYTES)).toBe("200 MB");
    expect(tamanhoLegivel(1536)).toBe("2 kB");
    expect(tamanhoLegivel(1.5 * 1024 ** 3)).toBe("1,5 GB");
    expect(dataPorExtenso("2026-12-18T10:12:00Z")).toBe("18 de dezembro de 2026, 10:12");
    expect(caminhoLevantamento("org", "ed", "u", "volta.mp4")).toBe("org/edificios/ed/levantamento/u-volta.mp4");
  });
});

describe("posições gravadas fora do sítio (dados antigos)", () => {
  it("o equipamento fica entre o chão e o teto do piso, e dentro da laje", () => {
    const sala = ativo({ tipo: "espaco", piso: "1", area_m2: 40 });
    const alto = ativo({ tipo: "equipamento", piso: "1", categoria: "AVAC", pos_x: 18, pos_y: 21, pos_z: 4 });
    const fora = ativo({ tipo: "equipamento", piso: "1", pos_x: -30, pos_y: -3.5, pos_z: 9000 });
    const p = gerarPlanta([sala, alto, fora]);
    const a = p.porAtivo[alto.id]!, f = p.porAtivo[fora.id]!;
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.y + a.alt).toBeLessThanOrEqual(ALTURA_PISO);
    expect(f.y).toBe(0);
    for (const c of [a, f]) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(p.largura);
      expect(c.z).toBeGreaterThanOrEqual(0);
      expect(c.z).toBeLessThanOrEqual(p.profundidade);
    }
    expect(p.profundidade).toBeLessThanOrEqual(200);
  });

  it("a laje cresce para apanhar uma sala posta longe, e a sala nunca sai dela", () => {
    const grande = ativo({ tipo: "espaco", piso: "1", area_m2: 420, pos_x: 10, pos_y: 3.5, pos_z: 8 });
    const longe = ativo({ tipo: "espaco", piso: "1", area_m2: 28, pos_x: 60, pos_y: 3.5, pos_z: 12 });
    const p = gerarPlanta([grande, longe]);
    for (const id of [grande.id, longe.id]) {
      const c = p.porAtivo[id]!;
      expect(c.x - c.larg / 2).toBeGreaterThanOrEqual(0);
      expect(c.x + c.larg / 2).toBeLessThanOrEqual(p.largura + 1e-6);
      expect(c.z - c.prof / 2).toBeGreaterThanOrEqual(0);
      expect(c.z + c.prof / 2).toBeLessThanOrEqual(p.profundidade + 1e-6);
      expect(c.y).toBe(0);
    }
    expect(p.largura).toBeGreaterThan(60);
  });
});

describe("câmara", () => {
  it("afasta-se mais num ecrã ao alto do que num ecrã ao baixo", () => {
    const baixo = distanciaParaCaber(10, 40, 2.25);
    const alto = distanciaParaCaber(10, 40, 375 / 420);
    expect(baixo).toBeCloseTo(10 / Math.sin((20 * Math.PI) / 180), 5);
    expect(alto).toBeGreaterThan(baixo);
    // a esfera cabe: o raio visto a essa distância não passa o meio ângulo mais apertado
    const meioH = Math.atan(Math.tan((20 * Math.PI) / 180) * (375 / 420));
    expect(Math.asin(10 / alto)).toBeCloseTo(meioH, 5);
    expect(distanciaParaCaber(0, 40, 1)).toBe(0);
  });

  it("um piso sozinho: mais perto do que a esfera, e a aresta da frente cabe", () => {
    for (const aspeto of [1242 / 678, 341 / 486]) {
      const d = distanciaParaPiso(29, 26, 40, aspeto);
      expect(d).toBeLessThan(distanciaParaCaber(Math.hypot(29, 26) / 2, 40, aspeto));
      // a aresta da frente está a d − (prof/2)·cos; a meia largura da laje tem de caber no meio ângulo horizontal
      const cos = 0.72 / Math.hypot(1.05, 0.72);
      const meioH = Math.atan(Math.tan((20 * Math.PI) / 180) * aspeto);
      expect(Math.atan(14.5 / (d - 13 * cos))).toBeLessThanOrEqual(meioH + 1e-9);
    }
    expect(distanciaParaPiso(29, 26, 40, 341 / 486)).toBeGreaterThan(distanciaParaPiso(29, 26, 40, 1242 / 678));
  });
});

describe("erros de leitura", () => {
  it("tabela em falta só pelos códigos 42P01 e PGRST205", () => {
    expect(tabelaEmFalta({ code: "42P01" })).toBe(true);
    expect(tabelaEmFalta({ code: "PGRST205" })).toBe(true);
    expect(tabelaEmFalta({ code: "42501" })).toBe(false);
    expect(tabelaEmFalta(new Error("rede"))).toBe(false);
    expect(tabelaEmFalta(null)).toBe(false);
  });
});
