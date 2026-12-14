// 14/12 (Rúben: «uma área de monitorização onde vemos todos os logins feitos e que páginas visitaram e quanto tempo»).
// O registo da navegação, do lado do browser. Feito para não pesar na base (Micro do testarh, saturada):
//  · conta só o tempo ATIVO: separador visível e com uso (rato, teclado, toque, scroll) nos últimos PARADO_MS;
//  · junta as visitas e manda-as num só pedido (mon_registar), de minuto a minuto e só se algo mudou, ou ao esconder/fechar a página;
//  · nada de uma escrita por clique; a mesma visita volta com mais segundos (a base fica com o maior).
// Esta parte é pura (relógio, armazenamento e envio entram de fora) para se testar sem browser.

/** Uso parado há mais do que isto: o tempo deixa de contar (a leitura de uma página conta até aqui). */
export const PARADO_MS = 2 * 60 * 1000;
/** De quanto em quanto tempo se envia o lote (só se mudou alguma coisa). */
export const ENVIO_MS = 60 * 1000;
/** Uma entrada acaba ao fim de 30 min sem uso (o mesmo tempo da saída automática, Layout.tsx). */
export const ENTRADA_EXPIRA_MS = 30 * 60 * 1000;
/** Visitas mais curtas do que isto não se mandam sozinhas (passar por uma página a caminho de outra). */
export const MINIMO_SEGUNDOS = 1;

export type Dispositivo = "telemovel" | "desktop";

export interface Visita {
  id: string;
  entrada: string;
  org: string;
  pagina: string;
  /** ISO */
  entrou: string;
  segundos: number;
  dispositivo: Dispositivo;
  login: boolean;
}

export interface Armazem {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string): void;
  apagar(chave: string): void;
}

/** A resposta do envio: {ligado} quando a base respondeu; {erro} (ou null) quando falhou, com o motivo para se ver. */
export type Enviar = (lote: Visita[], aoSair: boolean) => Promise<{ ligado: boolean } | { erro: string } | null>;

export const CHAVE_ENTRADA = "olyvia.mon.entrada";
export const CHAVE_PENDENTES = "olyvia.mon.pendentes";
export const CHAVE_LOGIN = "olyvia.mon.login";
/** Empresas sem o registo ligado (org → quando se soube): não se volta a perguntar durante DESLIGADO_MS. */
export const CHAVE_DESLIGADAS = "olyvia.mon.desligadas";
/** 14/12: era 1 h e quem tinha a app aberta quando se ligou o registo só aparecia passada essa hora (o Miguel, na Mudelar).
 *  5 min: com a empresa desligada é um pedido curto, sem escrita, a cada ~6 min por pessoa. */
export const DESLIGADO_MS = 5 * 60 * 1000;
/** Como correu o último envio deste browser (para a consola e para a área de monitorização). */
export const CHAVE_ESTADO = "olyvia.mon.estado";

export interface EstadoRegisto {
  /** último envio aceite pela base */
  ok?: number;
  /** a falhar desde «desde», com o último motivo */
  erro?: { desde: number; em: number; motivo: string };
}

export function lerEstadoRegisto(armazem: Armazem): EstadoRegisto {
  try {
    const e = JSON.parse(armazem.ler(CHAVE_ESTADO) ?? "{}") as EstadoRegisto;
    return e && typeof e === "object" ? e : {};
  } catch { return {}; }
}

// ------------------------------------------------------------------ a página, sem ids

const PARAMS_DO_ECRA = ["aba", "vista", "ver", "ecra", "tab", "separador"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Um bocado do caminho que é um id (uuid, número, código comprido com algarismos, e-mail) passa a «:id». */
function eId(seg: string): boolean {
  if (UUID.test(seg) || /^\d+$/.test(seg) || seg.includes("@")) return true;
  return seg.length >= 16 && /\d/.test(seg);
}

/** A rota sem ids e só com os parâmetros que dizem o ecrã: «/negocios?vista=operacoes», «/pessoas/:id». */
export function paginaDaRota(pathname: string, search = ""): string {
  const caminho = ("/" + pathname.split("/").filter(Boolean).map((s) => (eId(decodeURIComponent(s)) ? ":id" : s)).join("/")).slice(0, 160);
  const p = new URLSearchParams(search);
  const fica = PARAMS_DO_ECRA.filter((k) => p.get(k)).map((k) => `${k}=${String(p.get(k)).slice(0, 30)}`);
  return fica.length ? `${caminho}?${fica.join("&")}` : caminho;
}

export function dispositivoDoEcra(largura: number): Dispositivo {
  return largura < 768 ? "telemovel" : "desktop";
}

export function novoId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // reserva (browsers antigos): uuid v4 com Math.random
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ------------------------------------------------------------------ o registador

interface Atual { visita: Visita; acumuladoMs: number; enviado: number }

export class Registador {
  private atual: Atual | null = null;
  /** Visitas fechadas e ainda por enviar. */
  private fechadas: Visita[] = [];
  private visivel = true;
  private ultimaInteracao: number;
  private marca: number;
  private aEnviar = false;
  /** org → quando se soube que está desligada */
  private desligadas: Record<string, number> = {};
  private entradaId: string | null = null;
  /** A página aberta, mesmo quando não conta (empresa desligada): para retomar quando o registo passar a ligado. */
  private ultima: { pagina: string; org: string | null; dispositivo: Dispositivo } | null = null;

  constructor(
    private agora: () => number,
    private armazem: Armazem,
    private enviar: Enviar,
  ) {
    this.ultimaInteracao = agora();
    this.marca = agora();
    // o que ficou de uma vez anterior (a página fechou antes de o envio confirmar): vai no próximo lote
    try {
      const v = armazem.ler(CHAVE_PENDENTES);
      if (v) { const l = JSON.parse(v) as Visita[]; if (Array.isArray(l)) this.fechadas.push(...l.filter((x) => x && x.id && x.pagina).slice(-50)); }
    } catch { /* lixo no armazém: ignora */ }
    try {
      const d = JSON.parse(armazem.ler(CHAVE_DESLIGADAS) ?? "{}") as Record<string, number>;
      if (d && typeof d === "object") this.desligadas = d;
    } catch { /* lixo no armazém: ignora */ }
  }

  /** A empresa tem o registo desligado (sabido há menos de DESLIGADO_MS). */
  desligadaEm(org: string | null): boolean {
    if (!org) return true;
    const t = this.desligadas[org];
    return typeof t === "number" && this.agora() - t < DESLIGADO_MS;
  }

  /** Soma o tempo ativo desde a última marca (até PARADO_MS depois da última interação). */
  private marcar(t = this.agora()): void {
    if (this.atual && this.visivel) {
      const fim = Math.min(t, this.ultimaInteracao + PARADO_MS);
      if (fim > this.marca) this.atual.acumuladoMs += fim - this.marca;
    }
    this.marca = t;
  }

  /** A entrada (sessão de uso): a mesma em todos os separadores; nova num login ou ao fim de 30 min sem uso. */
  private entrada(t: number, login: boolean): string {
    if (this.entradaId && !login) return this.entradaId;
    let id: string | null = null;
    if (!login) {
      try {
        const g = JSON.parse(this.armazem.ler(CHAVE_ENTRADA) ?? "null") as { id?: string; ultima?: number } | null;
        if (g?.id && typeof g.ultima === "number" && t - g.ultima < ENTRADA_EXPIRA_MS) id = g.id;
      } catch { /* nova */ }
    }
    this.entradaId = id ?? novoId();
    this.guardarEntrada(t);
    return this.entradaId;
  }

  private guardarEntrada(t: number): void {
    if (!this.entradaId) return;
    try { this.armazem.gravar(CHAVE_ENTRADA, JSON.stringify({ id: this.entradaId, ultima: t })); } catch { /* sem armazém */ }
  }

  /** Abriu-se uma página (ou mudou a empresa). Fecha a anterior. */
  pagina(pagina: string, org: string | null, dispositivo: Dispositivo): void {
    const t = this.agora();
    this.ultima = { pagina, org, dispositivo };
    if (this.atual && this.atual.visita.pagina === pagina && this.atual.visita.org === org) return;
    this.fecharAtual(t);
    if (!org || this.desligadaEm(org)) return;
    let login = false;
    try {
      const l = Number(this.armazem.ler(CHAVE_LOGIN));
      if (l && t - l < 5 * 60 * 1000) login = true;
      if (l) this.armazem.apagar(CHAVE_LOGIN);
    } catch { /* sem armazém */ }
    // uma página nova conta como uso (chegou-se aqui com um clique ou uma tecla)
    this.ultimaInteracao = t;
    this.marca = t;
    this.atual = {
      visita: { id: novoId(), entrada: this.entrada(t, login), org, pagina, entrou: new Date(t).toISOString(), segundos: 0, dispositivo, login },
      acumuladoMs: 0,
      enviado: -1,
    };
  }

  /** A página aberta não contava (empresa desligada) e já passou a espera: volta a contar sem ser preciso mudar de página. */
  private retomar(): void {
    const u = this.ultima;
    if (this.atual || !u?.org || this.desligadaEm(u.org)) return;
    this.pagina(u.pagina, u.org, u.dispositivo);
  }

  private fecharAtual(t: number): void {
    if (!this.atual) return;
    this.marcar(t);
    const a = this.atual;
    a.visita.segundos = Math.round(a.acumuladoMs / 1000);
    // só se manda se ainda não foi com estes segundos e se valeu a pena (ou se já tinha ido: fica o tempo certo)
    if (a.visita.segundos !== a.enviado && (a.visita.segundos >= MINIMO_SEGUNDOS || a.enviado >= 0)) this.fechadas.push({ ...a.visita });
    this.atual = null;
  }

  /** Rato, teclado, toque ou scroll. Quem chama já limita (uma vez a cada poucos segundos chega). */
  interacao(): void {
    this.retomar();
    const t = this.agora();
    this.marcar(t);
    this.ultimaInteracao = t;
    if (this.entradaId) this.guardarEntrada(t);
  }

  visibilidade(visivel: boolean): void {
    const t = this.agora();
    this.marcar(t);
    this.visivel = visivel;
    if (visivel) this.ultimaInteracao = t;
  }

  /** Segundos ativos da página aberta (para os testes e para depurar). */
  segundosAtuais(): number {
    if (!this.atual) return 0;
    this.marcar();
    return Math.round(this.atual.acumuladoMs / 1000);
  }

  /** O lote a mandar: as fechadas e a atual se ganhou segundos desde o último envio. */
  lote(): Visita[] {
    const l = [...this.fechadas];
    if (this.atual) {
      this.marcar();
      const s = Math.round(this.atual.acumuladoMs / 1000);
      if (s !== this.atual.enviado && s >= MINIMO_SEGUNDOS) l.push({ ...this.atual.visita, segundos: s });
    }
    return l.slice(-100);
  }

  /** Manda o lote, se houver. aoSair: a página vai esconder-se ou fechar (o envio tem de sobreviver: keepalive). */
  async enviarAgora(aoSair = false): Promise<void> {
    if (this.aEnviar) return;
    if (!aoSair) this.retomar();
    const lote = this.lote();
    if (!lote.length) return;
    // se a página fechar antes de o envio confirmar, fica guardado para a próxima vez
    if (aoSair) this.guardarPendentes(lote);
    this.aEnviar = true;
    try {
      const r = await this.enviar(lote, aoSair);
      if (!r || "erro" in r) { this.guardarPendentes(lote); this.falhou(r && "erro" in r ? r.erro : "sem resposta da base"); return; }
      this.correu();
      const ids = new Set(lote.map((v) => v.id));
      this.fechadas = this.fechadas.filter((v) => !ids.has(v.id));
      if (this.atual) { const e = lote.find((v) => v.id === this.atual!.visita.id); if (e) this.atual.enviado = e.segundos; }
      try { this.armazem.apagar(CHAVE_PENDENTES); } catch { /* sem armazém */ }
      if (!r.ligado) this.desligar(lote.map((v) => v.org));
    } catch (e) {
      this.guardarPendentes(lote);
      this.falhou(e instanceof Error ? e.message : String(e));
    } finally {
      this.aEnviar = false;
    }
  }

  /** O envio falhou: fica na consola e no estado que a área de monitorização mostra («registo a falhar»). */
  private falhou(motivo: string): void {
    const t = this.agora();
    const antes = lerEstadoRegisto(this.armazem);
    const estado: EstadoRegisto = { ...antes, erro: { desde: antes.erro?.desde ?? t, em: t, motivo: motivo.slice(0, 200) } };
    try { this.armazem.gravar(CHAVE_ESTADO, JSON.stringify(estado)); } catch { /* sem armazém */ }
    console.warn("[monitorizacao] o registo da navegação está a falhar:", motivo);
  }

  private correu(): void {
    try { this.armazem.gravar(CHAVE_ESTADO, JSON.stringify({ ok: this.agora() } satisfies EstadoRegisto)); } catch { /* sem armazém */ }
  }

  private guardarPendentes(lote: Visita[]): void {
    try { this.armazem.gravar(CHAVE_PENDENTES, JSON.stringify(lote.slice(-50))); } catch { /* sem armazém */ }
  }

  /** Estas empresas não têm o registo ligado: não se junta nem manda nada delas durante DESLIGADO_MS (em todos os separadores). */
  desligar(orgs: string[]): void {
    const t = this.agora();
    for (const o of orgs) this.desligadas[o] = t;
    if (this.atual && this.desligadas[this.atual.visita.org] === t) this.atual = null;
    this.fechadas = this.fechadas.filter((v) => this.desligadas[v.org] !== t);
    try { this.armazem.gravar(CHAVE_DESLIGADAS, JSON.stringify(this.desligadas)); } catch { /* sem armazém */ }
    try { this.armazem.apagar(CHAVE_PENDENTES); } catch { /* sem armazém */ }
  }

  /** Ligou-se o registo nesta empresa (pela área de monitorização): volta a contar já. */
  ligar(org: string): void {
    delete this.desligadas[org];
    try { this.armazem.gravar(CHAVE_DESLIGADAS, JSON.stringify(this.desligadas)); } catch { /* sem armazém */ }
  }
}
