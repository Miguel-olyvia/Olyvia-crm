/* Tipos do módulo gerado por scripts/controlo-gestao/preparar-maquete.cjs. */
export declare const MARKUP: string;
export declare function arrancarMaquete(
  D: unknown,
  raiz: HTMLElement,
  opts?: {
    ir?: (rota: string) => void;
    semAnimacao?: boolean;
    /** o motor do Analista (compatível com `window.claude`): ver analista/motorApp.ts */
    claude?: unknown;
    /** devolve o construtor PptxGenJS (import dinâmico do pacote; a CSP não deixa o CDN) */
    pptx?: () => Promise<unknown>;
  },
): () => void;
