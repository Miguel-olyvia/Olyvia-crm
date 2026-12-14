/* Tipos do módulo gerado por scripts/controlo-gestao/preparar-maquete.cjs. */
export declare const MARKUP: string;
export declare function arrancarMaquete(
  D: unknown,
  raiz: HTMLElement,
  opts?: {
    ir?: (rota: string) => void;
    /** redesenho ao vivo: sem entrada animada nem números a contar */
    semAnimacao?: boolean;
    /** redesenho ao vivo: a primeira rota não faz scroll para o topo (a página repõe a posição) */
    manterScroll?: boolean;
    /** o motor do Analista (compatível com `window.claude`): ver analista/motorApp.ts */
    claude?: unknown;
    /** 14/12 · comissões comerciais (Regras de comissão e Mês a mês em Comerciais): comissoes/apiComissoes.ts + custoRh da página */
    comissoes?: import("../comissoes/apiComissoes").ApiComissoes;
    /** devolve o construtor PptxGenJS (import dinâmico do pacote; a CSP não deixa o CDN) */
    pptx?: () => Promise<unknown>;
    /** «Ocultar nomes» ao montar, e aviso quando muda (para sobreviver aos redesenhos ao vivo) */
    priv?: boolean;
    onPriv?: (ligado: boolean) => void;
    /** só a Edge Function controlo-gestao-diaria: recebe o acesso à análise do dia com o painel montado sem ecrã */
    servidor?: (api: { numeros: () => unknown; diaria: (contexto: string, semanal?: boolean) => Promise<void> }) => void;
  },
): () => void;
/** Regras de contagem do processo (Ligações): f(D) devolve a lista do que está na etapa, um número, ou null sem dados. */
export declare const PROC_CONTA: Record<string, { un: [string, string]; regra: string; f: (D: any) => unknown[] | number | null }>;
