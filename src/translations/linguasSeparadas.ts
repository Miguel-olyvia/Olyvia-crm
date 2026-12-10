// Os carregadores das línguas quando a tabela vem partida por língua. Em dev e nos testes fica vazio: a tabela fundida já vem cheia.
// No build, o plugin vite-plugins/traducoesPorLingua.ts troca este módulo por `{ pt: () => import("virtual:traducoes/pt"), … }`.
export const carregadores: Partial<Record<string, () => Promise<{ default: Record<string, string> }>>> = {};
