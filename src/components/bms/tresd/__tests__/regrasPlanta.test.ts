// BMLar Beta: as regras do 3D do edifício (planta inventada a partir dos ativos, posições, boneco do técnico, levantamento).
import { describe, expect, it } from "vitest";
import {
  AFASTAMENTO_TODOS, ALTURA_PISO, CHAVE_SEM_PISO, LIMITE_AVISO_BYTES, MEDIDAS, OLHAR_TODOS, VIDRO, alturaDoPiso, bonecosDasTarefas, caminhoLevantamento, chaveDoPiso, dataPorExtenso,
  distanciaParaCaber, distanciaParaCaixa, distanciaParaPiso, encostarEtiqueta, enquadrarTodos, escolherToque, formaDoAtivo, gerarPlanta, horaLisboa, mimeDoFicheiro, modeloMaisRecente, nivelDoPiso, opacidadesDoPiso,
  meiaLarguraEtiqueta, ordenarPisos, pisoInicialComTecnicos, posicaoGravada, tabelaEmFalta, tamanhoLegivel, tipoLevantamentoDoFicheiro,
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
    // um número solto do mesmo nível não tira o nome escrito, mesmo que apareça mais vezes (21/12: um pedido aceite gravou «0»)
    expect(ordenarPisos(["0", "0", "RC"]).map((p) => p.nome)).toEqual(["RC"]);
    expect(ordenarPisos(["1", "Piso 1"]).map((p) => p.nome)).toEqual(["Piso 1"]);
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

describe("vista «Todos»", () => {
  it("os pisos com outro por baixo ficam de vidro; o de baixo, um piso sozinho e o modelo ficam opacos", () => {
    expect(opacidadesDoPiso(0, true, false)).toEqual({ laje: 1, chao: 1, paredes: 1 });
    expect(opacidadesDoPiso(1, true, false)).toEqual(VIDRO);
    expect(opacidadesDoPiso(3, true, false)).toEqual(VIDRO);
    expect(opacidadesDoPiso(1, false, false)).toEqual({ laje: 1, chao: 1, paredes: 1 });
    expect(opacidadesDoPiso(1, true, true)).toEqual({ laje: 1, chao: 1, paredes: 1 });
    for (const v of Object.values(VIDRO)) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(0.5); }
  });

  it("abre no piso do técnico; técnicos em vários pisos, nenhum ou um piso só: «Todos»", () => {
    const pisos = [{ chave: "n:-1" }, { chave: "n:0" }];
    expect(pisoInicialComTecnicos([{ piso: "n:-1" }], pisos)).toBe("n:-1");
    expect(pisoInicialComTecnicos([{ piso: "n:-1" }, { piso: "n:-1" }], pisos)).toBe("n:-1");
    expect(pisoInicialComTecnicos([{ piso: "n:-1" }, { piso: "n:0" }], pisos)).toBeNull();
    expect(pisoInicialComTecnicos([], pisos)).toBeNull();
    expect(pisoInicialComTecnicos([{ piso: "n:0" }], [{ chave: "n:0" }])).toBeNull();
    expect(pisoInicialComTecnicos([{ piso: "n:7" }], pisos)).toBeNull(); // piso que não está na planta
  });

  it("o técnico na caldeira da cave: a planta e os bonecos dão o piso -1", () => {
    const p = gerarPlanta([
      ativo({ id: "cald", tipo: "equipamento", piso: "-1", categoria: "Caldeira" }),
      ativo({ id: "rec", tipo: "espaco", piso: "RC", area_m2: 30 }),
    ]);
    const bs = bonecosDasTarefas([{ id: "t", ativo_id: "cald", estado: "em_curso", tecnico_nome: "André", checkin_em: "2026-12-18T14:31:00Z", inicio_previsto: "2026-12-18T14:00:00Z" }], p);
    expect(pisoInicialComTecnicos(bs, p.pisos)).toBe(chaveDoPiso("-1"));
    expect(bs[0]!.etiqueta).toBe("André · desde as 14:31");
  });

  // projeta um ponto com uma câmara em perspetiva (independente da fórmula): devolve as coordenadas normalizadas do ecrã
  const projetar = (pt: number[], cam: number[], alvo: number[], fov: number, aspeto: number) => {
    const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!);
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);
    const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    const norm = (a: number[]) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
    const f = norm(sub(alvo, cam)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    const v = sub(pt, cam), z = dot(v, f);
    const t = Math.tan((fov * Math.PI) / 360);
    return { x: dot(v, r) / (z * t * aspeto), y: dot(v, u) / (z * t), z };
  };

  it("enquadramento exato: os 8 cantos cabem (retrato 341×486, 375×486 e desktop), um toca a borda, e é mais justo do que a esfera", () => {
    const dir = [OLHAR_TODOS.x, OLHAR_TODOS.y, OLHAR_TODOS.z];
    const nd = Math.hypot(...dir);
    for (const [larg, prof, pisos] of [[29, 26, 2], [14, 10, 1], [40, 12, 2], [22, 18, 6]] as const) {
      const H = alturaDoPiso(pisos - 1, true) + ALTURA_PISO;
      const meia = { x: larg / 2, y: H / 2, z: prof / 2 };
      for (const aspeto of [341 / 486, 375 / 486, 1242 / 678]) {
        const d = distanciaParaCaixa(meia, OLHAR_TODOS, 40, aspeto);
        const cam = dir.map((v) => (v / nd) * d);
        let maior = 0;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const q = projetar([sx * meia.x, sy * meia.y, sz * meia.z], cam, [0, 0, 0], 40, aspeto);
          expect(q.z).toBeGreaterThan(0);
          expect(Math.abs(q.x)).toBeLessThanOrEqual(1 + 1e-9);
          expect(Math.abs(q.y)).toBeLessThanOrEqual(1 + 1e-9);
          maior = Math.max(maior, Math.abs(q.x), Math.abs(q.y));
        }
        expect(maior).toBeCloseTo(1, 6);
        expect(d).toBeLessThan(distanciaParaCaber(Math.hypot(larg, H, prof) / 2, 40, aspeto));
      }
    }
    expect(AFASTAMENTO_TODOS).toBeGreaterThan(0);
  });

  it("enquadrarTodos: a laje e o teto cabem sempre; nunca mais longe do que a esfera de antes; mais perto com muitos pisos e ao baixo", () => {
    const dir = [OLHAR_TODOS.x, OLHAR_TODOS.y, OLHAR_TODOS.z];
    const nd = Math.hypot(...dir);
    const casos = [[29, 26, 1], [29, 26, 2], [14, 10, 2], [22, 18, 5], [60, 12, 2], [10, 30, 3]] as const;
    for (const [larg, prof, pisos] of casos) {
      const H = alturaDoPiso(pisos - 1, true) + ALTURA_PISO;
      for (const aspeto of [341 / 486, 375 / 486, 1242 / 678]) {
        const { alvoY, distancia } = enquadrarTodos(larg, prof, pisos, true, 40, aspeto);
        const cam = dir.map((v, i) => (v / nd) * distancia + (i === 1 ? alvoY : 0));
        for (const sx of [-1, 1]) for (const y of [-0.2, H]) for (const sz of [-1, 1]) {
          const q = projetar([sx * larg * 0.5, y, sz * prof * 0.5], cam, [0, alvoY, 0], 40, aspeto);
          expect(Math.abs(q.x)).toBeLessThan(1);
          expect(Math.abs(q.y)).toBeLessThan(1);
        }
        const antes = distanciaParaCaber(Math.hypot(larg + 1.6, H + 1, prof + 0.6) / 2, 40, aspeto) * 1.06;
        expect(distancia).toBeLessThanOrEqual(antes + 1e-9);
      }
    }
    // ganha-se: 5 pisos ao alto, 2 pisos ao baixo
    const H5 = alturaDoPiso(4, true) + ALTURA_PISO;
    expect(enquadrarTodos(22, 18, 5, true, 40, 341 / 486).distancia).toBeLessThan(0.92 * distanciaParaCaber(Math.hypot(23.6, H5 + 1, 18.6) / 2, 40, 341 / 486) * 1.06);
    const H2 = alturaDoPiso(1, true) + ALTURA_PISO;
    expect(enquadrarTodos(29, 26, 2, true, 40, 1242 / 678).distancia).toBeLessThan(0.95 * distanciaParaCaber(Math.hypot(30.6, H2 + 1, 26.6) / 2, 40, 1242 / 678) * 1.06);
  });
});

describe("toque", () => {
  const eq = (id: string, opaco = false) => ({ ativoId: id, tipo: "equipamento" as const, opaco });
  const esp = (id: string, opaco: boolean) => ({ ativoId: id, tipo: "espaco" as const, opaco });
  const laje = (opaco: boolean) => ({ ativoId: null, tipo: "laje" as const, opaco });

  it("através da laje de vidro do RC toca-se a caldeira da cave", () => {
    expect(escolherToque([laje(false), eq("caldeira"), laje(true)])).toBe("caldeira");
    expect(escolherToque([esp("rececao", false), laje(false), eq("caldeira"), laje(true)])).toBe("caldeira");
  });

  it("uma superfície opaca tapa o que está atrás", () => {
    expect(escolherToque([laje(true), eq("escondido")])).toBeNull();
    expect(escolherToque([esp("sala", true), eq("escondido")])).toBe("sala");
  });

  it("sem equipamento: a primeira divisão; sem nada: vazio", () => {
    expect(escolherToque([esp("cima", false), laje(false), esp("baixo", true)])).toBe("cima");
    expect(escolherToque([laje(false), laje(true)])).toBeNull();
    expect(escolherToque([null, undefined])).toBeNull();
    expect(escolherToque([])).toBeNull();
  });

  it("o equipamento mais perto ganha", () => {
    expect(escolherToque([eq("perto"), eq("longe")])).toBe("perto");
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

describe("etiquetas dentro da moldura", () => {
  it("um ponto junto à borda esquerda puxa a etiqueta para dentro", () => {
    expect(encostarEtiqueta(20, 200, 309, 485, 90)).toEqual([90, 200]);
  });
  it("junto à borda direita e ao topo também", () => {
    expect(encostarEtiqueta(300, 4, 309, 485, 90)).toEqual([219, 12]);
  });
  it("um ponto a meio não se mexe", () => {
    expect(encostarEtiqueta(150, 200, 309, 485, 90)).toEqual([150, 200]);
  });
  it("um ponto fora da moldura não fica colado à borda", () => {
    expect(encostarEtiqueta(-40, 200, 309, 485, 90)).toEqual([-40, 200]);
    expect(encostarEtiqueta(150, 600, 309, 485, 90)).toEqual([150, 600]);
  });
  it("uma etiqueta mais larga do que a moldura fica ao centro", () => {
    expect(encostarEtiqueta(10, 100, 160, 300, 100)).toEqual([80, 100]);
  });
  it("a meia largura cresce com o texto e pára na largura máxima", () => {
    expect(meiaLarguraEtiqueta("RC")).toBeLessThan(20);
    expect(meiaLarguraEtiqueta("André Exemplo Pinto · desde as 14:31")).toBe(100);
  });
});

describe("um terreno construído com mais de 200 metros", () => {
  const longe = ativo({ id: "longe", tipo: "equipamento", piso: "0", pos_x: 230, pos_y: 0, pos_z: 10 });
  const rua = { v: 1 as const, pisos: [{ nivel: 0, salas: [{ id: "rua", nome: "Rua", x: 0, z: 0, larg: 240, prof: 20, chao: "cimento", ativoId: null, aberta: true as const }], paredes: [], aberturas: [], objetos: [], ligacoes: [] }] };
  it("a laje chega ao fim, e o que lá está fica no seu lugar", () => { const p = gerarPlanta([longe], { construcao: rua }); expect(p.largura).toBeGreaterThan(230); expect(Math.abs(p.porAtivo.longe!.x - 230)).toBeLessThanOrEqual(1); });
  it("sem nada construído, uma posição escrita à mão não faz crescer a laje sem fim", () => { expect(gerarPlanta([longe]).largura).toBeLessThanOrEqual(200); });
});
