/* 14/12 · Caderno de qualidade do Analista: montar o painel com um motor e fazer uma pergunta pela UI, como o CEO.
   Partilhado pela camada determinística (motor da app com uma Edge Function simulada) e pela manual (motor da app com a Edge real).
   Não muda nada no Analista: envolve o `sample` do motor (o mesmo objeto que a app passa em opts.claude) para registar as ferramentas
   declaradas, as chamadas com o resultado que o modelo recebeu, o modo e o texto final. */
import { MARKUP, arrancarMaquete } from "../maquete/maquete.js";
import type { ChamadaFeita, Execucao } from "./avaliar";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Motor = { use: (n: string) => unknown; notaRegisto?: string };
export type FerramentaDeclarada = { name: string; description: string; inputSchema?: unknown };

export type Registo = {
  /** as ferramentas que a maquete passou ao sample (antes do corte do motor da app) */
  declaradas: FerramentaDeclarada[];
  chamadas: ChamadaFeita[];
  modo?: string;
  texto: string;
  erro?: string;
  /** o primeiro input da última pergunta (regras do sistema + histórico + pergunta) */
  input: { role: string; content: string }[];
};

/**
 * Envolve o motor: o `sample` regista tudo em `reg`. `maxFerramentas` = o que o sample diz à maquete em limits() (a maquete corta a lista
 * por aí): sem valor, o do próprio motor (igual à app); com um número alto, a maquete passa todas e o motor da app corta como sempre.
 */
export function envolverMotor(motor: Motor, reg: Registo, maxFerramentas?: number): Motor {
  return {
    get notaRegisto() { return motor.notaRegisto ?? ""; },
    use(n: string) {
      const v = motor.use(n);
      if (n !== "sample" || typeof v !== "function") return v;
      const base = v as ((input: J, o: J) => Promise<{ text: string }>) & { limits?: () => Promise<J> };
      const sample = async (input: J, o: J = {}) => {
        reg.input = input;
        reg.modo = o.modelTier;
        reg.declaradas = (o.tools ?? []).map((t: J) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
        const tools = (o.tools ?? []).map((t: J) => ({
          ...t,
          execute: async (args: J, c: J) => {
            const resultado = await t.execute(args, c);
            reg.chamadas.push({ nome: t.name, args: args && typeof args === "object" ? args : {}, resultado: JSON.parse(JSON.stringify(resultado ?? null)) });
            return resultado;
          },
        }));
        try {
          const r = await base(input, { ...o, tools });
          reg.texto = String(r?.text ?? "");
          return r;
        } catch (e) {
          reg.erro = `${(e as J)?.code ?? "erro"}: ${(e as Error)?.message ?? e}`;
          reg.texto = String((e as J)?.text ?? "");
          throw e;
        }
      };
      return Object.assign(sample, {
        limits: async () => (maxFerramentas ? { tools: { maxCount: maxFerramentas } } : base.limits ? await base.limits() : null),
      });
    },
  };
}

export const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export const textoDe = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

export type Painel = { raiz: HTMLElement; parar: () => void; reg: Registo };

/** Monta o painel (como a página do Controlo de Gestão) com o motor envolvido. */
export async function montarPainel(D: unknown, motor: Motor, op: { maxFerramentas?: number; priv?: boolean; hash?: string } = {}): Promise<Painel> {
  if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  document.body.innerHTML = "";
  location.hash = op.hash ?? "";
  const reg: Registo = { declaradas: [], chamadas: [], texto: "", input: [] };
  const raiz = document.createElement("div");
  raiz.className = "cg-root";
  raiz.innerHTML = MARKUP;
  document.body.appendChild(raiz);
  const r = arrancarMaquete(D, raiz, { semAnimacao: true, claude: envolverMotor(motor, reg, op.maxFerramentas), priv: !!op.priv }) as unknown;
  const parar = typeof r === "function" ? (r as () => void) : () => {};
  // o Analista liga-se em assíncrono (anInit): espera pelo botão
  for (let i = 0; i < 100 && (raiz.querySelector("#anBtn") as HTMLElement).hidden; i++) await espera(20);
  return { raiz, parar, reg };
}

/** Faz a pergunta pela caixa do Analista e espera pela resposta (ou pelo erro). Devolve a execução para avaliar. */
export async function perguntar(p: Painel, caso: { id: string; pergunta: string }, op: { limiteMs?: number; medir?: () => { pedidos: number; bytes: number } } = {}): Promise<Execucao> {
  const { raiz, reg } = p;
  reg.chamadas = []; reg.texto = ""; reg.erro = undefined; reg.modo = undefined;
  const antes = op.medir?.() ?? { pedidos: 0, bytes: 0 };
  if ((raiz.querySelector("#an") as HTMLElement).hidden) (raiz.querySelector("#anBtn") as HTMLButtonElement).click();
  (raiz.querySelector("#anQ") as HTMLTextAreaElement).value = caso.pergunta;
  const t0 = Date.now();
  (raiz.querySelector("#anF") as HTMLFormElement).dispatchEvent(new Event("submit", { cancelable: true }));
  const fim = t0 + (op.limiteMs ?? 10_000);
  await espera(5);
  // ocupado enquanto o botão «Parar» está à vista
  while (Date.now() < fim && !(raiz.querySelector("#anStop") as HTMLElement).hidden) await espera(10);
  const ms = Date.now() - t0;
  if (!(raiz.querySelector("#anStop") as HTMLElement).hidden) reg.erro = reg.erro ?? `tempo: sem resposta em ${Math.round(ms / 1000)} s`;
  const depois = op.medir?.() ?? { pedidos: 0, bytes: 0 };
  return { caso: caso.id, pergunta: caso.pergunta, chamadas: [...reg.chamadas], texto: reg.texto, ms, pedidos: depois.pedidos - antes.pedidos, bytes: depois.bytes - antes.bytes, modo: reg.modo, erro: reg.erro };
}
