// A entrada da Olyvia: o que a página diz à cena 3D. Não importa o three: funciona igual sem 3D (ninguém está a ouvir).
// As páginas (Landing, Auth…) escrevem aqui; o PalcoEntrada, que tem a cena, lê.

/** Onde estamos: a dar a volta ao planeta (a entrada) ou à porta de casa (o login e a família dele). */
export type Lugar = "entrada" | "casa";
/** O que a ovelha está a fazer. `tapa`: orelhas nos olhos (a palavra-passe); `espreita`: levanta uma. */
export type Gesto = "livre" | "le" | "tapa" | "espreita" | "pensa" | "corre";
/** Uma reação de uma vez só. */
export type Reacao = "tecla" | "erro" | "certo" | "salto";
export interface EstadoPalco { lugar: Lugar; /** 0 a 1, o scroll da entrada. */ progresso: number; gesto: Gesto; /** Um ponto do ecrã para onde olhar (em píxeis); sem ele, segue o rato. */ olhar: { x: number; y: number } | null }

const inicial = (): EstadoPalco => ({ lugar: "casa", progresso: 0, gesto: "livre", olhar: null });
let estado = inicial();
const aoMudar = new Set<(e: EstadoPalco) => void>(), aoReagir = new Set<(r: Reacao) => void>();

export const palco = {
  ler: () => estado,
  definir(p: Partial<EstadoPalco>) {
    const novo = { ...estado, ...p };
    if (novo.lugar === estado.lugar && novo.progresso === estado.progresso && novo.gesto === estado.gesto && novo.olhar?.x === estado.olhar?.x && novo.olhar?.y === estado.olhar?.y) return;
    estado = novo;
    aoMudar.forEach((f) => f(estado));
  },
  reagir(r: Reacao) { aoReagir.forEach((f) => f(r)); },
  ouvir(mudar: (e: EstadoPalco) => void, reagir: (r: Reacao) => void) {
    aoMudar.add(mudar); aoReagir.add(reagir);
    return () => { aoMudar.delete(mudar); aoReagir.delete(reagir); };
  },
  repor() { estado = inicial(); },
};

/** O gesto da ovelha no login, a partir do que se está a fazer no formulário. */
export function gestoDoLogin(o: { aEnviar: boolean; campo: "email" | "password" | null; aMostrar: boolean; recuperar: boolean }): Gesto {
  if (o.aEnviar) return "corre";
  if (o.campo === "password") return o.aMostrar ? "espreita" : "tapa";
  if (o.campo === "email") return "le";
  return o.recuperar ? "pensa" : "livre";
}
