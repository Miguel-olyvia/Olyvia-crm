// 14/12 (Rúben: «faltam ícones nos materiais»): cada material e cada equipamento com o seu ícone; o genérico só para o que não se reconhece.
import { describe, expect, it } from "vitest";
import {
  Archive, Bolt, CircleDot, Crosshair, Disc3, Droplet, Droplets, FlipHorizontal2, Grid3x3, Lightbulb, Package, PaintBucket, PanelsLeftRight,
  Radar, Scissors, ShowerHead, Toilet, Truck, Wind, Wrench,
} from "lucide-react";
import { iconeDoEquipamento, iconeDoMaterial } from "./iconesMateriais";
import { produtoDaLinha } from "../real/produtosDaObra";

describe("o ícone de cada material (os da 1056)", () => {
  it.each([
    ["Válvula Click Clack Níquel", CircleDot],
    ["Revestimento GRACIA ARENA 7,50x30", Grid3x3],
    ["SANITA ROUND BRANCO BRILHO", Toilet],
    ["Bide Round branco brilho", Toilet],
    ["Espelho CAMARINO c/ 2 Portas c/ 2 Prateleiras 60x80x12", FlipHorizontal2],
    ["Base de Duche STONE PLUS 75x170", ShowerHead],
    ["Coluna de Duche INVERTER R", ShowerHead],
    ["Torneira de Bidé CASSIO", Droplets],
    ["RESGUARDO BASIC FRONTAL 1F 1P 160-165", PanelsLeftRight],
    ["LATERAL FIXO BASIC 70", PanelsLeftRight],
    ["Móvel AXIS com pés c/lavatório 60x81x45 - 3 Gav", Archive],
    ["Lavatório Cerâmica Suspenso", Droplet],
    ["Aplique LED 12W", Lightbulb],
    ["Cola flexível C2TE", PaintBucket],
  ])("%s", (n, I) => expect(iconeDoMaterial(n)).toBe(I));

  it("o nome não diz nada: vale a subcategoria e depois a categoria do Catálogo", () => {
    expect(iconeDoMaterial("CASSIO 3000", "Torneira Lavatório", "Torneiras & Misturadoras")).toBe(Droplets);
    expect(iconeDoMaterial("ARENA 30x60", null, "Revestimentos")).toBe(Grid3x3);
    expect(iconeDoMaterial("XPTO 12")).toBe(Package);
  });
});

describe("o ícone de cada equipamento: um por tipo", () => {
  it.each([
    ["Aspirador industrial", Wind], ["Detetor de tubagens", Radar], ["Cortadora de azulejo 120 cm", Scissors], ["Misturadora de cola", PaintBucket],
    ["Nível laser", Crosshair], ["Rebarbadora", Disc3], ["Aparafusadora", Bolt],
  ])("%s", (n, I) => expect(iconeDoEquipamento(n)).toBe(I));

  it("os sete da obra têm ícones diferentes; a chave inglesa fica para o desconhecido e a Frota é a carrinha", () => {
    const L = ["Aspirador industrial", "Detetor de tubagens", "Cortadora de azulejo 120 cm", "Misturadora de cola", "Nível laser", "Rebarbadora", "Aparafusadora"];
    expect(new Set(L.map((n) => iconeDoEquipamento(n))).size).toBe(L.length);
    expect(iconeDoEquipamento("Coisa rara")).toBe(Wrench);
    expect(iconeDoEquipamento("Renault Master · AA-12-BC", "Frota")).toBe(Truck);
  });
});

describe("o produto lido da base", () => {
  it("a primeira fotografia http(s) e os nomes da categoria", () => {
    expect(produtoDaLinha({ sku: "A1", image_urls: ["", "data:x", "https://x/y.jpg"], cat: { name: "Sanitas" }, sub: null }))
      .toEqual({ foto: "https://x/y.jpg", cat: "Sanitas", sub: null });
    expect(produtoDaLinha({ sku: "A1", image_urls: null, cat: null, sub: { name: "Bases Duche" } })).toEqual({ foto: null, cat: null, sub: "Bases Duche" });
  });
});
