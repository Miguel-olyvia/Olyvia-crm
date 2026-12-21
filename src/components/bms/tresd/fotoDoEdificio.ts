// BMLar Beta (21/12/2026, fase D): a imagem do modo foto. Junta o que a cena mostra com uma moldura e a faixa da BMG por baixo
// (o nome do edifício, as estrelas da saúde e o dia). Só canvas 2D: não importa three nem React.
import type { IdMoldura } from "./regrasColecao";

/** As cores da identidade BMG (styles/tema-bmg.css): osso, tinta e azul. */
export const OSSO = "#F5F0E8", TINTA = "#16161D", AZUL = "#4462FF", OURO = "#C9A227", AMARELO = "#F5B301";

export interface DadosFoto {
  nome: string;
  /** 1 a 5; 0 = sem saúde (não se desenham estrelas). */
  estrelas: number;
  /** «21 de dezembro de 2026». */
  dia: string;
  moldura: IdMoldura;
}

/** Uma estrela de cinco pontas, cheia ou só o contorno. */
function estrela(c: CanvasRenderingContext2D, x: number, y: number, r: number, cheia: boolean, cor: string) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    c[i ? "lineTo" : "moveTo"](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
  if (cheia) { c.fillStyle = cor; c.fill(); } else { c.strokeStyle = cor; c.lineWidth = Math.max(1, r * 0.14); c.stroke(); }
}

/** Corta o texto com «…» para caber na largura. */
function caber(c: CanvasRenderingContext2D, t: string, larg: number): string {
  if (c.measureText(t).width <= larg) return t;
  let s = t;
  while (s.length > 1 && c.measureText(`${s}…`).width > larg) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Junta a imagem da cena com a moldura escolhida e a faixa da BMG. Devolve um PNG (ou null sem canvas 2D). */
export async function comporFoto(png: string, d: DadosFoto): Promise<Blob | null> {
  const img = new Image();
  img.src = png;
  try { await img.decode(); } catch { return null; }
  const W = img.naturalWidth, H = img.naturalHeight;
  if (!W || !H) return null;
  const borda = d.moldura === "dourada" ? Math.round(Math.min(W, H) * 0.03) : 0;
  // a faixa cresce com a imagem (numa foto ao alto conta a largura; numa deitada, não passa de 1,6 vezes a altura)
  const faixa = Math.round(Math.max(64, Math.min(W, H * 1.6) * 0.075));
  const tela = document.createElement("canvas");
  tela.width = W + borda * 2;
  tela.height = H + borda * 2 + faixa;
  const c = tela.getContext("2d");
  if (!c) return null;
  // o fundo (a moldura dourada é um gradiente de ouro, com um fio escuro por dentro)
  if (d.moldura === "dourada") {
    const g = c.createLinearGradient(0, 0, tela.width, tela.height);
    g.addColorStop(0, "#8C6A12"); g.addColorStop(0.3, "#E8C95A"); g.addColorStop(0.55, OURO); g.addColorStop(0.8, "#F3DC8A"); g.addColorStop(1, "#8C6A12");
    c.fillStyle = g;
  } else c.fillStyle = TINTA;
  c.fillRect(0, 0, tela.width, tela.height);
  c.drawImage(img, borda, borda, W, H);
  if (borda) { c.strokeStyle = "rgba(0,0,0,0.45)"; c.lineWidth = 2; c.strokeRect(borda - 1, borda - 1, W + 2, H + 2); }

  // a faixa: em baixo, cor de tinta (na dourada, por dentro da moldura)
  const fx = borda, fy = borda + H, fw = W, fh = faixa + (borda ? 0 : 0);
  c.fillStyle = TINTA;
  c.fillRect(fx, fy, fw, fh);
  // o fio de cor por cima da faixa: azul BMG, ouro ou uma fila de estrelinhas
  if (d.moldura === "estrelas") {
    const r = Math.max(4, faixa * 0.06), passo = r * 4;
    for (let x = fx + passo / 2; x < fx + fw; x += passo) estrela(c, x, fy, r, true, AMARELO);
  } else {
    c.fillStyle = d.moldura === "dourada" ? OURO : AZUL;
    c.fillRect(fx, fy, fw, Math.max(3, Math.round(faixa * 0.05)));
  }
  const m = Math.round(faixa * 0.32), meio = fy + fh / 2;
  // à direita: as estrelas da saúde e o dia
  const re = Math.round(faixa * 0.11), larguraEstrelas = d.estrelas ? re * 2.4 * 5 : 0;
  c.textBaseline = "middle";
  let direita = fx + fw - m;
  if (d.estrelas) {
    for (let i = 4; i >= 0; i--) estrela(c, direita - re - (4 - i) * re * 2.4, meio - faixa * 0.14, re, i < d.estrelas, d.moldura === "dourada" ? OURO : AMARELO);
  }
  c.textAlign = "right";
  c.fillStyle = "rgba(245,240,232,0.75)";
  c.font = `500 ${Math.round(faixa * 0.15)}px Mulish, system-ui, sans-serif`;
  c.fillText(d.dia, direita, d.estrelas ? meio + faixa * 0.2 : meio);
  direita -= Math.max(larguraEstrelas, c.measureText(d.dia).width) + m;
  // à esquerda: «BMG SERVICES» pequeno e o nome do edifício grande
  c.textAlign = "left";
  c.fillStyle = d.moldura === "dourada" ? OURO : AZUL;
  c.font = `700 ${Math.round(faixa * 0.14)}px Jost, system-ui, sans-serif`;
  c.fillText("BMG SERVICES", fx + m, meio - faixa * 0.17);
  c.fillStyle = OSSO;
  c.font = `600 ${Math.round(faixa * 0.27)}px Jost, system-ui, sans-serif`;
  c.fillText(caber(c, d.nome, Math.max(40, direita - fx - m)), fx + m, meio + faixa * 0.13);
  return new Promise((ok) => tela.toBlob((b) => ok(b), "image/png"));
}

/** O nome do ficheiro: «BMG Sede Teste 2026-12-21.png» (sem os caracteres que o Windows não aceita). */
export const nomeDoFicheiro = (nome: string, hoje: string) => `BMG ${nome.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()} ${hoje}.png`;

