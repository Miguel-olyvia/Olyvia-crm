// BMG Services, o Mundo: a luz do dia. A hora manda em tudo: a posição e a cor do sol, o céu, a sombra e quando o interior acende.
import * as THREE from "three";

export interface Ambiente {
  sol: THREE.Color; solForca: number; ceu: THREE.Color; chao: THREE.Color; hemi: number;
  fundoCima: THREE.Color; fundoBaixo: THREE.Color; noite: number; dir: THREE.Vector3; exposicao: number;
}
interface Chave { h: number; sol: string; f: number; ceu: string; chao: string; hemi: number; cima: string; baixo: string; noite: number; exp: number }
// da madrugada à noite; a cor de fundo parte sempre do osso da marca
const CHAVES: readonly Chave[] = [
  { h: 0, sol: "#8FA4FF", f: 0.75, ceu: "#5A66A0", chao: "#2B2B45", hemi: 0.85, cima: "#1B2038", baixo: "#454763", noite: 1, exp: 1.05 },
  { h: 6, sol: "#8FA4FF", f: 0.7, ceu: "#5768B0", chao: "#33324C", hemi: 0.9, cima: "#262C4A", baixo: "#625E7E", noite: 0.95, exp: 1.05 },
  { h: 7.3, sol: "#FFB37A", f: 1.9, ceu: "#B8C2EE", chao: "#A08A7C", hemi: 1.1, cima: "#93A5DC", baixo: "#FBD8B8", noite: 0.35, exp: 1 },
  { h: 9, sol: "#FFE2B8", f: 3, ceu: "#D8E4FA", chao: "#C9B79F", hemi: 1.25, cima: "#BCD0F0", baixo: "#F6EEDF", noite: 0, exp: 1 },
  { h: 13, sol: "#FFF3DE", f: 3.3, ceu: "#E2EBFB", chao: "#D3C4AC", hemi: 1.3, cima: "#C4D8F2", baixo: "#F7F1E6", noite: 0, exp: 1 },
  { h: 16.4, sol: "#FFDDA6", f: 3.1, ceu: "#DCE2F6", chao: "#CDB597", hemi: 1.2, cima: "#BCCBEB", baixo: "#F9EAD3", noite: 0, exp: 1 },
  { h: 17.8, sol: "#FF9A5C", f: 2.4, ceu: "#B9B4E0", chao: "#A98570", hemi: 1.1, cima: "#8D92CF", baixo: "#FFC79C", noite: 0.45, exp: 1 },
  { h: 19, sol: "#9AA6FF", f: 0.9, ceu: "#5A64AE", chao: "#3A3550", hemi: 0.95, cima: "#2E3356", baixo: "#7C6C8C", noite: 0.95, exp: 1.05 },
  { h: 24, sol: "#8FA4FF", f: 0.75, ceu: "#5A66A0", chao: "#2B2B45", hemi: 0.85, cima: "#1B2038", baixo: "#454763", noite: 1, exp: 1.05 },
];
const mist = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const num = (a: number, b: number, t: number) => a + (b - a) * t;

export function ambienteDaHora(hora: number): Ambiente {
  const h = ((hora % 24) + 24) % 24;
  let i = 0; while (i + 2 < CHAVES.length && CHAVES[i + 1]!.h <= h) i++;
  const a = CHAVES[i]!, b = CHAVES[i + 1]!, t = THREE.MathUtils.smoothstep(h, a.h, b.h);
  const dia = h > 6.6 && h < 18.4;
  // de dia o sol anda de nascente a poente; à noite a lua fica quieta, alta e de lado
  const k = dia ? (h - 6.6) / 11.8 : 0.32, az = -2.2 + k * 2.6, el = dia ? 0.26 + Math.sin(k * Math.PI) * 0.62 : 0.85;
  return {
    sol: mist(a.sol, b.sol, t), solForca: num(a.f, b.f, t), ceu: mist(a.ceu, b.ceu, t), chao: mist(a.chao, b.chao, t), hemi: num(a.hemi, b.hemi, t),
    fundoCima: mist(a.cima, b.cima, t), fundoBaixo: mist(a.baixo, b.baixo, t), noite: num(a.noite, b.noite, t), exposicao: num(a.exp, b.exp, t),
    dir: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el) * 0.9 + 0.28).normalize(),
  };
}
