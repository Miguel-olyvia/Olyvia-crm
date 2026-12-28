// O desenho do mapa: as ruas verdadeiras (OpenStreetMap, pelo OpenFreeMap) com as cores da marca, que mudam com a hora do dia.
// Só cores fixas em cada camada: mudar a hora muda uma cor na placa gráfica e não obriga a refazer o mapa.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

export interface Cores { terra: string; verde: string; agua: string; rua: string; forte: string; predio: string; aceso: string; ceu: string; horizonte: string; texto: string; contorno: string; noite: number }
const NOITE: Cores = { terra: "#171B33", verde: "#1C2B3B", agua: "#0C1126", rua: "#2A3056", forte: "#4B5788", predio: "#2A3056", aceso: "#E8B265", ceu: "#0A0E20", horizonte: "#2F3363", texto: "#D3D9F8", contorno: "#12162B", noite: 1 };
const DIACLARO: Cores = { terra: "#F4EDE1", verde: "#D3E5C6", agua: "#A9CBEF", rua: "#FFFFFF", forte: "#FFE0B0", predio: "#FBF5EB", aceso: "#FFF7EA", ceu: "#BCD6F5", horizonte: "#F8EFE0", texto: "#3A3F63", contorno: "#FFFDF8", noite: 0 };
const CHAVES: readonly (readonly [number, Cores])[] = [
  [0, NOITE], [6.2, NOITE],
  [7.7, { terra: "#EAD6CB", verde: "#BBCBB4", agua: "#93A5DC", rua: "#FFF1E4", forte: "#FFC79C", predio: "#F6DCCF", aceso: "#FFD08A", ceu: "#93A5DC", horizonte: "#FFC9A0", texto: "#3F3A5C", contorno: "#FFF4EA", noite: 0.35 }],
  [9, DIACLARO], [16.2, DIACLARO],
  [17.9, { terra: "#5A4A70", verde: "#4C5870", agua: "#434D8F", rua: "#86709A", forte: "#FFA36B", predio: "#75608C", aceso: "#EDB98A", ceu: "#3B3F7E", horizonte: "#FF9A6B", texto: "#FFF1E6", contorno: "#40365F", noite: 0.6 }],
  [19.4, NOITE], [24, NOITE],
];
const canal = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
export const mistura = (a: string, b: string, t: number): string => `#${[0, 1, 2].map((i) => Math.round(canal(a, i) + (canal(b, i) - canal(a, i)) * t).toString(16).padStart(2, "0")).join("")}`;
export function coresDaHora(minutos: number): Cores {
  const h = (((minutos / 60) % 24) + 24) % 24; let i = 0;
  while (i + 2 < CHAVES.length && CHAVES[i + 1]![0] <= h) i++;
  const [ha, a] = CHAVES[i]!, [hb, b] = CHAVES[i + 1]!, x = Math.min(1, Math.max(0, (h - ha) / (hb - ha))), t = x * x * (3 - 2 * x);
  return Object.fromEntries(Object.keys(a).map((k) => { const c = k as keyof Cores; return [k, c === "noite" ? a.noite + (b.noite - a.noite) * t : mistura(a[c] as string, b[c] as string, t)]; })) as unknown as Cores;
}

const LETRA = ["Noto Sans Regular"], LETRA_FORTE = ["Noto Sans Bold"], NOME = ["coalesce", ["get", "name:pt"], ["get", "name"]];
const largura = (a: number, b: number, c: number) => ["interpolate", ["exponential", 1.5], ["zoom"], 8, a, 13, b, 18, c];
/** Metros por pixel no nível 0 à latitude de Lisboa: transforma alturas em pixels em metros, para a luz ter o mesmo tamanho a qualquer distância. */
export const METROS_PIXEL = 61_085;
const emMetros = (px: unknown) => ["interpolate", ["exponential", 0.5], ["zoom"], 4, ["*", px, METROS_PIXEL / 2 ** 4], 20, ["*", px, METROS_PIXEL / 2 ** 20]];
const estado = (k: string, senao: unknown) => ["coalesce", ["feature-state", k], senao];

export function estiloDoMapa(c: Cores): StyleSpecification {
  const f = (x: unknown) => x as LayerSpecification, ruas = { type: "line", source: "ruas", "source-layer": "transportation", layout: { "line-cap": "round", "line-join": "round" } };
  return {
    version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    transition: { duration: 500, delay: 0 },
    sky: ceuDoMapa(c) as StyleSpecification["sky"], light: { anchor: "map", intensity: 0.28, color: "#ffffff", position: [1.3, 210, 40] },
    sources: {
      ruas: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
      pontos: { type: "geojson", promoteId: "id", data: { type: "FeatureCollection", features: [] } },
      luzes: { type: "geojson", promoteId: "id", tolerance: 0, data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      f({ id: "terra", type: "background", paint: { "background-color": c.terra } }),
      f({ id: "mata", type: "fill", source: "ruas", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": c.verde, "fill-opacity": 0.7, "fill-antialias": false } }),
      f({ id: "parque", type: "fill", source: "ruas", "source-layer": "park", paint: { "fill-color": c.verde, "fill-opacity": 0.6 } }),
      f({ id: "agua", type: "fill", source: "ruas", "source-layer": "water", paint: { "fill-color": c.agua } }),
      f({ id: "rio", type: "line", source: "ruas", "source-layer": "waterway", minzoom: 9, paint: { "line-color": c.agua, "line-width": largura(0.4, 1, 5) } }),
      f({ ...ruas, id: "rua-pequena", minzoom: 12, filter: ["in", ["get", "class"], ["literal", ["minor", "service"]]], paint: { "line-color": c.rua, "line-width": largura(0, 0.7, 11) } }),
      f({ ...ruas, id: "rua-media", minzoom: 9, filter: ["in", ["get", "class"], ["literal", ["secondary", "tertiary"]]], paint: { "line-color": c.rua, "line-width": largura(0.3, 1.8, 17) } }),
      f({ ...ruas, id: "rua-grande", minzoom: 5, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]], paint: { "line-color": c.forte, "line-width": largura(0.7, 2.6, 22) } }),
      f({ id: "halo", type: "circle", source: "pontos", paint: { "circle-color": estado("c", "#8A90B5"), "circle-radius": ["interpolate", ["linear"], ["zoom"], ...[[6, 0.55], [13, 1], [17, 1.7]].flatMap(([z, k]) => [z, ["*", k, estado("r", 6)]])], "circle-blur": 0.9, "circle-opacity": estado("o", 0), "circle-pitch-alignment": "map" } }),
      ...["onda-1", "onda-2"].map((id) => f({ id, type: "circle", source: "pontos", paint: { "circle-color": "rgba(0,0,0,0)", "circle-radius": 0, "circle-stroke-color": estado("c", "#8A90B5"), "circle-stroke-width": 2.5, "circle-stroke-opacity": 0, "circle-pitch-alignment": "map", "circle-radius-transition": { duration: 0 }, "circle-stroke-opacity-transition": { duration: 0 } } })),
      ...([["predios", ["!=", ["%", ["to-number", ["id"], 1], 9], 0], c.predio], ["predios-acesos", ["==", ["%", ["to-number", ["id"], 1], 9], 0], c.aceso]] as const).map(([id, filter, cor]) =>
        f({ id, type: "fill-extrusion", source: "ruas", "source-layer": "building", minzoom: 13, filter: ["all", ["!", ["has", "hide_3d"]], filter], paint: { "fill-extrusion-color": cor, "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-height": ["coalesce", ["get", "render_height"], 5], "fill-extrusion-opacity": 0.92, "fill-extrusion-vertical-gradient": true } })),
      f({ id: "luzes", type: "fill-extrusion", source: "luzes", paint: { "fill-extrusion-color": estado("c", "#A9AECB"), "fill-extrusion-height": emMetros(estado("h", 0)), "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.94, "fill-extrusion-vertical-gradient": false } }),
      f({ id: "nome-rua", type: "symbol", source: "ruas", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": NOME, "text-font": LETRA, "text-size": 12 }, paint: { "text-color": c.texto, "text-halo-color": c.contorno, "text-halo-width": 1.4, "text-opacity": 0.75 } }),
      f({ id: "nome-bairro", type: "symbol", source: "ruas", "source-layer": "place", minzoom: 11.5, maxzoom: 16, filter: ["in", ["get", "class"], ["literal", ["suburb", "neighbourhood", "quarter", "village"]]], layout: { "text-field": NOME, "text-font": LETRA, "text-size": 12.5, "text-letter-spacing": 0.04, "text-max-width": 8 }, paint: { "text-color": c.texto, "text-halo-color": c.contorno, "text-halo-width": 1.5, "text-opacity": 0.6 } }),
      f({ id: "nome-cidade", type: "symbol", source: "ruas", "source-layer": "place", minzoom: 5, maxzoom: 14, filter: ["in", ["get", "class"], ["literal", ["city", "town"]]], layout: { "text-field": NOME, "text-font": LETRA_FORTE, "text-size": ["interpolate", ["linear"], ["zoom"], 5, 11, 12, 17], "symbol-sort-key": ["coalesce", ["get", "rank"], 99] }, paint: { "text-color": c.texto, "text-halo-color": c.contorno, "text-halo-width": 1.8, "text-opacity": 0.92 } }),
    ],
  };
}
export const ceuDoMapa = (c: Cores) => ({ "sky-color": c.ceu, "horizon-color": c.horizonte, "fog-color": c.horizonte, "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75, "atmosphere-blend": 0 });
/** O que muda com a hora, camada a camada. */
export const pinturas = (c: Cores): [string, string, string][] => [
  ["terra", "background-color", c.terra], ["mata", "fill-color", c.verde], ["parque", "fill-color", c.verde], ["agua", "fill-color", c.agua], ["rio", "line-color", c.agua],
  ["rua-pequena", "line-color", c.rua], ["rua-media", "line-color", c.rua], ["rua-grande", "line-color", c.forte], ["predios", "fill-extrusion-color", c.predio], ["predios-acesos", "fill-extrusion-color", c.aceso],
  ...["nome-rua", "nome-bairro", "nome-cidade"].flatMap((id): [string, string, string][] => [[id, "text-color", c.texto], [id, "text-halo-color", c.contorno]]),
];
/** Um círculo de `raio` metros à volta de um ponto (a base da luz de cada edifício). */
export function roda(lng: number, lat: number, raio: number, lados = 18): [number, number][] {
  const x = raio / (111_320 * Math.cos((lat * Math.PI) / 180)), y = raio / 110_574;
  return Array.from({ length: lados + 1 }, (_, i) => { const a = ((i % lados) / lados) * Math.PI * 2; return [lng + Math.cos(a) * x, lat + Math.sin(a) * y]; });
}
