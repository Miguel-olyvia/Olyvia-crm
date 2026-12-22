// Que momentos de um vídeo vale a pena guardar (22/12/2026). Antes guardavam-se de tantos em tantos segundos, e saíam tremidos,
// paredes lisas e repetidos. Agora vê-se o vídeo em ponto pequeno, mede-se cada momento e ficam os nítidos que mostram coisas novas,
// espalhados por toda a volta. As mesmas contas servem a câmara da app, enquanto se filma. Puras, com testes.

/** O tamanho em que se mede: chega para se notar o tremido e é leve para um telemóvel. */
export const LARG_MEDIDA = 320, ALT_MEDIDA = 180;
const MARCA_L = 16, MARCA_A = 9;

export interface Medida {
  /** Quanto há de contornos finos: baixo quando está tremido ou desfocado. */
  nitidez: number;
  /** A parte da imagem com contornos (0 a 1): quase nada numa parede lisa ou numa porta encostada à câmara. */
  conteudo: number;
  /** O claro e o escuro médios (0 a 255). */
  luz: number;
  /** A imagem em 16 por 9 quadradinhos cinzentos, para comparar com as outras. */
  marca: Uint8Array;
}
export interface Momento extends Medida { t: number }

/** Abaixo disto não se vê nada que ajude. */
const CONTEUDO_MIN = 0.012, LUZ_MIN = 22;
export const vazio = (m: Pick<Medida, "conteudo" | "luz">): boolean => m.conteudo < CONTEUDO_MIN || m.luz < LUZ_MIN;

/** A imagem em cinzento (0 a 255), um valor por ponto. */
export function cinzento(rgba: Uint8ClampedArray, n: number): Uint8Array {
  const c = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) c[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
  return c;
}

export function medir(c: Uint8Array, l: number, a: number): Medida {
  const soma = new Float64Array(MARCA_L * MARCA_A), conta = new Uint32Array(MARCA_L * MARCA_A);
  let luz = 0, lap = 0, lap2 = 0, bordas = 0, n = 0;
  for (let y = 0; y < a; y++) {
    const my = Math.min(MARCA_A - 1, Math.floor((y * MARCA_A) / a)) * MARCA_L;
    for (let x = 0; x < l; x++) {
      const i = y * l + x, v = c[i]!, m = my + Math.min(MARCA_L - 1, Math.floor((x * MARCA_L) / l));
      luz += v; soma[m]! += v; conta[m]!++;
      if (x < 1 || y < 1 || x >= l - 1 || y >= a - 1) continue;
      const e = c[i - 1]!, d = c[i + 1]!, k = c[i - l]!, b = c[i + l]!, q = 4 * v - e - d - k - b;
      lap += q; lap2 += q * q; n++;
      if (Math.abs(d - e) + Math.abs(b - k) > 26) bordas++;
    }
  }
  const media = n ? lap / n : 0, marca = new Uint8Array(MARCA_L * MARCA_A);
  for (let i = 0; i < marca.length; i++) marca[i] = conta[i] ? soma[i]! / conta[i]! : 0;
  return { nitidez: n ? lap2 / n - media * media : 0, conteudo: n ? bordas / n : 0, luz: l * a ? luz / (l * a) : 0, marca };
}

/** Quanto duas imagens são diferentes (0 iguais, 1 nada a ver). Não conta estar uma mais clara do que a outra. */
export function diferenca(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let ma = 0, mb = 0, s = 0;
  for (let i = 0; i < n; i++) { ma += a[i]!; mb += b[i]!; }
  ma /= n; mb /= n;
  for (let i = 0; i < n; i++) s += Math.abs(a[i]! - ma - (b[i]! - mb));
  return Math.min(1, s / n / 64);
}

/** A partir desta diferença, já se está a ver outra coisa. */
const OUTRA_COISA = 0.3;

/** Os `n` momentos que ficam (posições em `ms`, por ordem do vídeo): nítidos, sem vazios, espalhados e diferentes uns dos outros. */
export function escolherMomentos(ms: readonly Momento[], n: number): number[] {
  if (n <= 0 || !ms.length) return [];
  const uteis = ms.map((_, i) => i).filter((i) => !vazio(ms[i]!));
  // um vídeo todo escuro ou desfocado: mais vale mandar o que há do que nada
  const de = uteis.length ? uteis : ms.map((_, i) => i);
  if (de.length <= n) return de;
  const ordem = [...de].sort((a, b) => ms[a]!.nitidez - ms[b]!.nitidez), nota = new Map(ordem.map((i, k) => [i, 0.15 + (0.85 * k) / (ordem.length - 1)]));
  const passo = Math.max(1e-6, (ms[de[de.length - 1]!]!.t - ms[de[0]!]!.t) / n);
  const novidade = new Map(de.map((i) => [i, 1])), ficam: number[] = [];
  while (ficam.length < n) {
    let melhor = -1, valor = -1;
    for (const i of de) { const v = novidade.get(i)! * nota.get(i)!; if (v > valor && !ficam.includes(i)) { valor = v; melhor = i; } }
    if (melhor < 0) break;
    ficam.push(melhor);
    for (const i of de) {
      const longe = Math.min(1, Math.abs(ms[i]!.t - ms[melhor]!.t) / passo), outra = Math.min(1, diferenca(ms[i]!.marca, ms[melhor]!.marca) / OUTRA_COISA);
      novidade.set(i, Math.min(novidade.get(i)!, longe * (0.35 + 0.65 * outra)));
    }
  }
  return ficam.sort((a, b) => a - b);
}

/** Os instantes em que se espreita um vídeo: dois por segundo, entre `min` e `max`, os do meio primeiro (se faltar tempo, já há de tudo). */
export function espreitar(duracao: number, min: number, max: number): number[] {
  if (!Number.isFinite(duracao) || duracao <= 0) return [];
  const n = Math.min(max, Math.max(min, Math.round(duracao * 2))), t = Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * duracao * 100) / 100);
  return [...t.filter((_, i) => i % 2 === 0), ...t.filter((_, i) => i % 2 === 1)];
}

/** 94 segundos → «1:34». */
export const relogio = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
