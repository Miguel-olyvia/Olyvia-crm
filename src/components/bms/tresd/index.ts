// BMG Services: o 3D do edifício (especificação, secções 7 e 20). O ecrã, o motor e a ligação à base vivem em ../mundo; aqui ficam as
// regras (o formato da planta, as colisões, o ambiente, os desafios), o catálogo e o levantamento.
//  - Edificio3D: a ficha do edifício, para a equipa; Vista3DEdificio: o portal do cliente.
export { Edificio3D, Vista3DEdificio, type Edificio3DProps, type Vista3DEdificioProps } from "../mundo/Edificio3D";
export { LevantamentoEdificio } from "./Levantamento";
