// BMLar Beta: o 3D do edifício (especificação, secção 7). Leve: o three só se carrega quando o 3D monta (carregarCena.ts).
//  - Edificio3D: a ficha do edifício (com «Mover ativos» para quem edita e o levantamento por baixo);
//  - Vista3DEdificio: o mesmo 3D só de leitura, para o portal do cliente.
export { Edificio3D, Vista3DEdificio, type Edificio3DProps, type Vista3DEdificioProps } from "./Edificio3D";
export { LevantamentoEdificio } from "./Levantamento";
