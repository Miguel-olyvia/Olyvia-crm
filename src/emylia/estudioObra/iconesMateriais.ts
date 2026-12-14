// 14/12 (Rúben: «faltam ícones nos materiais»): o ícone de cada material e de cada equipamento no separador Materiais do Estúdio da obra.
// O material escolhe-o pelo nome e, se o nome não disser nada, pela subcategoria e pela categoria do Catálogo; o equipamento pelo tipo.
// O mesmo conjunto (lucide) das tarefas (iconeDaTarefa); Package e Wrench ficam só para o que não se reconhece.
import type { LucideIcon } from "lucide-react";
import {
  AppWindow, Archive, Bath, Bolt, CircleDot, Container, CookingPot, Crosshair, Cylinder, Disc3, DoorOpen, Drill, Droplet, Droplets, Fan,
  Flame, FlipHorizontal2, Grid3x3, Hammer, Layers, Lightbulb, Package, PaintBucket, PaintRoller, PanelsLeftRight, Plug, Radar,
  Refrigerator, Scissors, Shovel, ShowerHead, Spline, Toilet, Truck, WashingMachine, Wind, Wrench, Microwave,
} from "lucide-react";

/** Por ordem: a primeira regra que bate ganha (a torneira de duche é torneira; a coluna de duche é duche). */
const REGRAS_MAT: [RegExp, LucideIcon][] = [
  [/torneira|misturadora|monocomando|chuveiro higi/, Droplets],
  [/v[áa]lvula|click.?clack/, CircleDot],
  [/sif[ãa]o|tubo|canaliza|multicamada|esgoto|liga[çc][ãa]o flex|joelho|uni[ãa]o/, Spline],
  [/resguardo|divis[óo]ria|lateral fixo|painel de vidro|frontal 1f/, PanelsLeftRight],
  [/base de duche|bases? duche|coluna de duche|colunas? duche|duche|chuveiro/, ShowerHead],
  [/banheira/, Bath],
  [/sanita|bid[ée]|urin|loi[çc]as? sanit|kit.*sanit|autoclismo/, Toilet],
  [/espelho/, FlipHorizontal2],
  [/m[óo]vel|m[óo]veis|arm[áa]rio|mobili[áa]rio|gaveta|tampo|bancada|roupeiro|coluna (suspensa|de arruma)/, Archive],
  [/lavat[óo]rio|cuba|lava.?lou[çc]a|lava.?loi[çc]a/, Droplet],
  [/aplique|led|ilumina|l[âa]mpada|candeeiro|foco|spot/, Lightbulb],
  [/tomada|interruptor|eletric|cabo|quadro el|disjuntor/, Plug],
  [/esquentador|caldeira|termoacumulador|aquecimento|g[áa]s/, Flame],
  [/exaustor|ventila|ventax|extrator/, Fan],
  [/frigor[íi]fico|combinado/, Refrigerator],
  [/m[áa]quina (de )?lavar|m[áa]quina (de )?secar|lavar roupa|secar roupa/, WashingMachine],
  [/micro.?ondas|forno/, Microwave],
  [/placa (de )?(indu|vitro|g[áa]s|el[ée]t)|fog[ãa]o|cozinha/, CookingPot],
  [/porta.?rolos|toalheiro|cabide|pia[çc]aba|saboneteira|dispensador|acess[óo]rio/, Package],
  [/porta/, DoorOpen],
  [/janela/, AppWindow],
  [/laminado|spc|vin[íi]lico|microcimento|painel de resina/, Layers],
  [/revest|azulej|cer[âa]mic|porcel[âa]nic|paviment|mosaico|ladrilh|pedra|m[áa]rmore|r[ée]gua|rodap[ée]/, Grid3x3],
  [/tinta|primário|verniz/, PaintRoller],
  [/cola|argamassa|cimento|betumaç|silicone|impermeabiliz|massa|materiais/, PaintBucket],
  [/parafuso|bucha|ferragem|puxador|dobradi/, Bolt],
];

/** O ícone de um material: pelo nome; se o nome não chegar, pela subcategoria e depois pela categoria do Catálogo. */
export function iconeDoMaterial(nome: string, sub?: string | null, cat?: string | null): LucideIcon {
  for (const t of [nome, sub, cat]) {
    if (!t) continue;
    const s = t.toLowerCase();
    const r = REGRAS_MAT.find(([re]) => re.test(s));
    if (r) return r[1];
  }
  return Package;
}

const REGRAS_EQ: [RegExp, LucideIcon][] = [
  [/aspirador/, Wind],
  [/detetor|detector|scanner/, Radar],
  [/n[íi]vel|laser/, Crosshair],
  [/misturador/, PaintBucket],
  [/rebarbadora|disco/, Disc3],
  [/cortadora|corta.?azulej|serra/, Scissors],
  [/aparafusadora|aparafusar/, Bolt],
  [/berbequim|furadora|perfurador/, Drill],
  [/martelo|demolidor/, Hammer],
  [/carro de m[ãa]o|p[áa] |enxada/, Shovel],
  [/prensa/, Cylinder],
  [/contentor|big.?bag/, Container],
  [/carrinha|viatura|cami[ãa]o|furg|renault|ford|peugeot|citro|fiat|mercedes|opel|iveco/, Truck],
];

/** O ícone de um equipamento, pelo tipo; a chave inglesa fica para o que não se reconhece. */
export function iconeDoEquipamento(nome: string, origem?: string): LucideIcon {
  const s = nome.toLowerCase();
  if (origem === "Frota") return Truck;
  return REGRAS_EQ.find(([re]) => re.test(s))?.[1] ?? Wrench;
}
