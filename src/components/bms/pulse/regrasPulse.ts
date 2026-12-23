// BMLar Beta (18/12/2026): as regras puras do Pulse do técnico e do Overview (especificação, secção 11).
// O servidor volta a verificar tudo (bmg_beta_tarefa_checkin e bmg_beta_tarefa_checkout): aqui só se decide o que se mostra,
// o que se pode tocar e que texto se escreve. Horas e dias sempre em Europe/Lisbon.
import { RAIO_CHECKIN_M, distanciaMetros, type Tarefa } from "@/lib/bms/tiposOperacao";

export const FUSO = "Europe/Lisbon";

/** Um instante (texto da base, com «+00:00» ou «Z», ou Date) em ms. Nunca se comparam datas como texto. */
export const ms = (x: string | Date): number => new Date(x).getTime();

// ---------------------------------------------------------------------------------------------------------------- dias e horas

/** Quanto o relógio de Lisboa está à frente do UTC, em ms, num instante. */
function desvioLisboa(instante: number): number {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instante));
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0);
  const comoUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return comoUtc - Math.floor(instante / 1000) * 1000;
}

/** O dia de Lisboa (ano, mês, dia) de um instante. */
export function diaLisboa(agora: Date): { ano: number; mes: number; dia: number } {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(agora);
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0);
  return { ano: v("year"), mes: v("month"), dia: v("day") };
}

/** A meia-noite de Lisboa de um dia (o mês e o dia podem passar do limite: o Date.UTC acerta). */
function meiaNoiteLisboa(ano: number, mes: number, dia: number): Date {
  const alvo = Date.UTC(ano, mes - 1, dia);
  let t = alvo - desvioLisboa(alvo);
  t = alvo - desvioLisboa(t); // segunda volta: acerta nos dias de mudança da hora
  return new Date(t);
}

/**
 * O intervalo [de, ate) em ISO de `dias` dias de Lisboa, a começar `desloc` dias depois do dia de `agora`.
 * intervaloDias(agora) = hoje; intervaloDias(agora, 1, 7) = os 7 dias depois de hoje.
 */
export function intervaloDias(agora: Date, desloc = 0, dias = 1): { de: string; ate: string } {
  const { ano, mes, dia } = diaLisboa(agora);
  return { de: meiaNoiteLisboa(ano, mes, dia + desloc).toISOString(), ate: meiaNoiteLisboa(ano, mes, dia + desloc + dias).toISOString() };
}

/** «10:12» (Lisboa). */
export function horaLisboa(iso: string): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** «quinta-feira, 18 de dezembro» (Lisboa). */
export function dataPorExtenso(iso: string | Date): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: FUSO, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
}

/** A chave do dia de Lisboa («2026-12-18») de um instante. */
export function chaveDia(iso: string | Date): string {
  const { ano, mes, dia } = diaLisboa(new Date(iso));
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** «10:00 às 11:30». */
export function horasPrevistas(t: Pick<Tarefa, "inicio_previsto" | "duracao_min">): string {
  const fim = new Date(new Date(t.inicio_previsto).getTime() + t.duracao_min * 60_000).toISOString();
  return `${horaLisboa(t.inicio_previsto)} às ${horaLisboa(fim)}`;
}

/** «1 h 30 min», «45 min». */
export function duracaoTexto(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  if (h && r) return `${h} h ${r} min`;
  if (h) return `${h} h`;
  return `${r} min`;
}

// ---------------------------------------------------------------------------------------------------------------- listas do técnico

/** O dia do técnico numa frase: «3 trabalhos em 2 edifícios, 5 h. O próximo é às 14:00.» Só conta o que falta fazer. */
export function resumoDoDia(tarefas: readonly Pick<Tarefa, "estado" | "edificio_id" | "duracao_min" | "inicio_previsto">[], agora: Date): string | null {
  const falta = tarefas.filter((t) => t.estado === "atribuida" || t.estado === "em_curso");
  if (!falta.length) return tarefas.length ? "Está tudo feito por hoje." : null;
  const sitios = new Set(falta.map((t) => t.edificio_id)).size, min = falta.reduce((s, t) => s + t.duracao_min, 0);
  const proxima = falta.filter((t) => t.estado === "atribuida" && ms(t.inicio_previsto) >= agora.getTime()).sort((a, b) => ms(a.inicio_previsto) - ms(b.inicio_previsto))[0];
  return `${falta.length === 1 ? "Falta 1 trabalho" : `Faltam ${falta.length} trabalhos`}${sitios > 1 ? ` em ${sitios} edifícios` : ""}, ${duracaoTexto(min)}.${proxima ? ` O próximo é às ${horaLisboa(proxima.inicio_previsto)}.` : ""}`;
}

/** Hoje: as em curso primeiro (incluindo as que ficaram por fechar de outro dia), depois pela hora prevista. */
export function ordenarHoje(tarefas: readonly Tarefa[]): Tarefa[] {
  const unicas = [...new Map(tarefas.map((t) => [t.id, t])).values()];
  const peso = (t: Tarefa) => (t.estado === "em_curso" ? 0 : t.estado === "atribuida" ? 1 : 2);
  return unicas.sort((a, b) => peso(a) - peso(b) || ms(a.inicio_previsto) - ms(b.inicio_previsto));
}

/** «A seguir»: as tarefas agrupadas por dia de Lisboa, pela ordem. */
export function agruparPorDia(tarefas: readonly Tarefa[]): { dia: string; titulo: string; tarefas: Tarefa[] }[] {
  const grupos = new Map<string, Tarefa[]>();
  for (const t of [...tarefas].sort((a, b) => ms(a.inicio_previsto) - ms(b.inicio_previsto))) {
    const k = chaveDia(t.inicio_previsto);
    grupos.set(k, [...(grupos.get(k) ?? []), t]);
  }
  return [...grupos.entries()].map(([dia, lista]) => ({ dia, titulo: dataPorExtenso(lista[0].inicio_previsto), tarefas: lista }));
}

/** A base aceita o check-in a partir de 3 horas antes da hora marcada (BMS105) e sem limite depois. */
export const ANTECEDENCIA_CHECKIN_MS = 3 * 60 * 60_000;

/** O instante a partir do qual o check-in é aceite. */
export function inicioCheckin(t: Pick<Tarefa, "inicio_previsto">): Date {
  return new Date(ms(t.inicio_previsto) - ANTECEDENCIA_CHECKIN_MS);
}

/** Ainda é cedo para o check-in? Devolve o texto a mostrar, ou null se já pode. */
export function cedoParaCheckin(t: Pick<Tarefa, "inicio_previsto">, agora: Date): string | null {
  const desde = inicioCheckin(t);
  if (agora.getTime() >= desde.getTime()) return null;
  const hora = horaLisboa(desde.toISOString());
  if (chaveDia(desde) === chaveDia(agora)) return `Pode fazer o check-in a partir das ${hora}.`;
  return `Pode fazer o check-in a partir das ${hora} de ${dataPorExtenso(desde)}.`;
}

/** Tolerância antes de uma tarefa atribuída contar como atrasada. */
export const TOLERANCIA_ATRASO_MS = 15 * 60_000;

/** Atrasada: atribuída, sem check-in, com a hora de início passada há mais de 15 minutos (de hoje ou de dias anteriores). */
export function atrasada(t: Pick<Tarefa, "estado" | "inicio_previsto" | "checkin_em">, agora: Date): boolean {
  return t.estado === "atribuida" && !t.checkin_em && ms(t.inicio_previsto) + TOLERANCIA_ATRASO_MS < agora.getTime();
}

/** «Atrasada desde as 07:00» (de hoje) ou «Atrasada desde 17 de dezembro» (de um dia anterior). */
export function textoAtraso(inicioIso: string, agora: Date): string {
  if (chaveDia(inicioIso) === chaveDia(agora)) return `Atrasada desde as ${horaLisboa(inicioIso)}`;
  return `Atrasada desde ${new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long" }).format(new Date(inicioIso))}`;
}

// ---------------------------------------------------------------------------------------------------------------- localização e check-in

/**
 * A localização só está ligada entre «tocar na tarefa e pedir a localização» e o check-in (secção 11.3).
 * `pedidaPara` é a tarefa para a qual o técnico tocou em «Ativar a localização». Noutra tarefa, numa tarefa em curso ou concluída,
 * ou sem pedido, fica desligada. Assim o check-in e o check-out desligam-na sozinhos.
 */
export function localizacaoLigada(tarefa: Pick<Tarefa, "id" | "estado"> | null | undefined, pedidaPara: string | null): boolean {
  return !!tarefa && !!pedidaPara && tarefa.id === pedidaPara && tarefa.estado === "atribuida";
}

export type EstadoLocalizacao = "desligada" | "a_procurar" | "ok" | "erro";
export type ErroLocalizacao = "negada" | "indisponivel" | "tempo" | "sem_suporte";

export interface Posicao {
  lat: number;
  lng: number;
  /** Precisão em metros (o raio de confiança do GPS). */
  precisao: number | null;
  /** O instante (ms) em que o GPS deu esta posição. */
  em: number;
}

/** Uma posição com mais de 60 s já não conta para o check-in (o GPS pode ter deixado de responder). */
export const IDADE_MAX_POSICAO_MS = 60_000;
export const TEXTO_DESATUALIZADA = "A localização está desatualizada. Vá para junto de uma janela ou para a rua.";

export function posicaoValida(p: Posicao | null, agoraMs: number): p is Posicao {
  return !!p && agoraMs - p.em <= IDADE_MAX_POSICAO_MS;
}

export interface CoordenadasEdificio {
  latitude: number | null;
  longitude: number | null;
}

export type MotivoCheckin = "sem_localizacao" | "a_procurar" | "desatualizada" | "perto" | "longe" | "sem_coordenadas" | "edificio_desconhecido";

export interface AvaliacaoCheckin {
  pode: boolean;
  motivo: MotivoCheckin;
  distancia: number | null;
  texto: string;
}

/** «Está a 120 m do edifício», «Está a 1,2 km do edifício». */
export function textoDistancia(m: number): string {
  if (m < 1000) return `Está a ${Math.round(m)} m do edifício.`;
  const km = m / 1000;
  const n = km < 10 ? km.toLocaleString("pt-PT", { maximumFractionDigits: 1 }) : String(Math.round(km));
  return `Está a ${n} km do edifício.`;
}

export const TEXTO_LONGE = `Aproxime-se do edifício: o check-in faz-se a menos de ${RAIO_CHECKIN_M} m.`;
export const TEXTO_SEM_COORDENADAS = "Este edifício ainda não tem coordenadas. O check-in fica registado com a sua localização.";
export const TEXTO_EDIFICIO_DESCONHECIDO = "Não foi possível ler a morada do edifício. A distância é confirmada ao fazer o check-in.";

/**
 * Pode fazer check-in? Sem localização: nunca (critério de aceitação). Com localização: a menos de RAIO_CHECKIN_M da morada,
 * ou em qualquer sítio se o edifício não tem coordenadas (a base aceita e guarda a distância nula).
 * `edificio` undefined = não se conseguiu ler o edifício: deixa tentar e a base decide (BMS101 se estiver longe).
 */
export function avaliarCheckin(
  estado: EstadoLocalizacao,
  posicao: Posicao | null,
  edificio: CoordenadasEdificio | null | undefined,
  agoraMs: number = Date.now(),
): AvaliacaoCheckin {
  if (posicao && !posicaoValida(posicao, agoraMs)) return { pode: false, motivo: "desatualizada", distancia: null, texto: TEXTO_DESATUALIZADA };
  if (!posicao) {
    if (estado === "a_procurar") return { pode: false, motivo: "a_procurar", distancia: null, texto: "À procura da sua localização…" };
    return { pode: false, motivo: "sem_localizacao", distancia: null, texto: "Ative a localização para fazer o check-in." };
  }
  if (!edificio) return { pode: true, motivo: "edificio_desconhecido", distancia: null, texto: TEXTO_EDIFICIO_DESCONHECIDO };
  if (edificio.latitude == null || edificio.longitude == null) return { pode: true, motivo: "sem_coordenadas", distancia: null, texto: TEXTO_SEM_COORDENADAS };
  const distancia = distanciaMetros(posicao.lat, posicao.lng, Number(edificio.latitude), Number(edificio.longitude));
  if (distancia <= RAIO_CHECKIN_M) return { pode: true, motivo: "perto", distancia, texto: textoDistancia(distancia) };
  return { pode: false, motivo: "longe", distancia, texto: textoDistancia(distancia) };
}

/** O texto de cada erro da localização (os três códigos do GeolocationPositionError e o browser sem suporte). */
export function textoErroLocalizacao(e: ErroLocalizacao): string {
  switch (e) {
    case "negada": return "A localização está bloqueada para esta app. Sem ela não é possível fazer o check-in.";
    case "indisponivel": return "O telemóvel não está a conseguir saber onde está. Confirme que a localização está ligada e vá para perto de uma janela ou para a rua.";
    case "tempo": return "A localização está a demorar. Continue a tentar ou vá para a rua, junto à entrada.";
    case "sem_suporte": return "Este browser não dá a localização. Abra a app no Chrome (Android) ou no Safari (iPhone).";
  }
}

/** Como ligar a localização, por telemóvel. Curto, para ler na rua. */
export const AJUDA_LOCALIZACAO: readonly { onde: string; passos: string }[] = [
  { onde: "Android (Chrome)", passos: "Toque no cadeado ao lado do endereço › Permissões › Localização › Permitir. Ligue também a Localização nas definições rápidas do telemóvel." },
  { onde: "iPhone (Safari)", passos: "Definições › Privacidade e segurança › Serviços de localização: ligado. Depois Definições › Safari › Localização › Perguntar ou Permitir." },
];

/** O código do GeolocationPositionError (1, 2, 3) no nosso nome. */
export function erroDoCodigo(codigo: number): ErroLocalizacao {
  if (codigo === 1) return "negada";
  if (codigo === 3) return "tempo";
  return "indisponivel";
}

/** A ligação para o mapa: pelas coordenadas, senão pela morada; sem as duas, nenhuma. */
export function ligacaoMapa(edificio: { latitude: number | null; longitude: number | null; morada: string | null; nome?: string | null } | null | undefined): string | null {
  if (!edificio) return null;
  if (edificio.latitude != null && edificio.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${edificio.latitude},${edificio.longitude}`)}`;
  }
  const morada = edificio.morada?.trim();
  if (!morada) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(morada)}`;
}

// ---------------------------------------------------------------------------------------------------------------- check-out

/** O que falta para submeter o check-out (vazio = pode submeter). Fotos e notas obrigatórias (critério de aceitação). */
export const MAX_FOTOS_CHECKOUT = 20;
export const MAX_LETRAS_NOTAS = 4000;

export function faltaParaCheckout(nFotos: number, notas: string): string[] {
  const falta: string[] = [];
  if (nFotos < 1) falta.push("Junte pelo menos uma foto.");
  if (nFotos > MAX_FOTOS_CHECKOUT) falta.push(`No máximo ${MAX_FOTOS_CHECKOUT} fotos. Tire ${nFotos - MAX_FOTOS_CHECKOUT}.`);
  if (!notas.trim()) falta.push("Escreva as notas do que fez.");
  if (notas.trim().length > MAX_LETRAS_NOTAS) falta.push(`As notas têm no máximo ${MAX_LETRAS_NOTAS} letras.`);
  return falta;
}

/** O caminho de uma foto do check-out no bucket: `{organization_id}/tarefas/{tarefa_id}/{uuid}.jpg`. */
export function caminhoFotoTarefa(orgTarefa: string, tarefaId: string, uuid: string, extensao = "jpg"): string {
  return `${orgTarefa}/tarefas/${tarefaId}/${uuid}.${extensao}`;
}

/** As novas dimensões para reduzir uma foto: o lado maior até `max`, sem aumentar. */
export function dimensoesReduzidas(largura: number, altura: number, max = 1600): { largura: number; altura: number } {
  const maior = Math.max(largura, altura);
  if (!maior || maior <= max) return { largura, altura };
  const f = max / maior;
  return { largura: Math.round(largura * f), altura: Math.round(altura * f) };
}

// ---------------------------------------------------------------------------------------------------------------- Overview

export type Agora =
  | { tipo: "em_curso"; tarefa: Tarefa }
  | { tipo: "atrasada"; tarefa: Tarefa }
  | { tipo: "proxima"; tarefa: Tarefa }
  | { tipo: "nada" };

/** O que o técnico está a fazer agora: a tarefa em curso; senão a atrasada mais antiga; senão a próxima atribuída de hoje; senão nada. */
export function oQueEstaAFazer(tarefas: readonly Tarefa[], agora: Date): Agora {
  const emCurso = tarefas.filter((t) => t.estado === "em_curso").sort((a, b) => ms(b.checkin_em ?? new Date(0)) - ms(a.checkin_em ?? new Date(0)));
  if (emCurso[0]) return { tipo: "em_curso", tarefa: emCurso[0] };
  const atrasadas = tarefas.filter((t) => atrasada(t, agora)).sort((a, b) => ms(a.inicio_previsto) - ms(b.inicio_previsto));
  if (atrasadas[0]) return { tipo: "atrasada", tarefa: atrasadas[0] };
  const { de, ate } = intervaloDias(agora);
  const proxima = tarefas
    .filter((t) => t.estado === "atribuida" && !atrasada(t, agora) && ms(t.inicio_previsto) >= ms(de) && ms(t.inicio_previsto) < ms(ate))
    .sort((a, b) => ms(a.inicio_previsto) - ms(b.inicio_previsto))[0];
  return proxima ? { tipo: "proxima", tarefa: proxima } : { tipo: "nada" };
}

/** O último check-in do técnico (a tarefa com o check-in mais recente). */
/** As tarefas com início em [de, ate) (instantes ISO). */
export function noIntervalo(t: Pick<Tarefa, "inicio_previsto">, de: string, ate: string): boolean {
  const x = ms(t.inicio_previsto);
  return x >= ms(de) && x < ms(ate);
}

export function ultimoCheckin(tarefas: readonly Tarefa[]): Tarefa | null {
  return tarefas.filter((t) => !!t.checkin_em).sort((a, b) => ms(b.checkin_em!) - ms(a.checkin_em!))[0] ?? null;
}

/** «a 12 m» ou null. */
export function textoDistanciaCheckin(m: number | null): string | null {
  if (m == null) return null;
  return m < 1000 ? `a ${Math.round(m)} m` : `a ${(m / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} km`;
}
