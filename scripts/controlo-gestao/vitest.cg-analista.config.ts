import { defineConfig } from "vitest/config";
import path from "path";

// 14/12 · Avaliação do Analista de Gestão com o modelo REAL (Gemini, pela Edge Function controlo-gestao-ai). Só à mão: fala com a rede,
// gasta créditos de IA da empresa e precisa de credenciais. Instruções no topo de cg-analista-avaliar.dom.test.ts.
// Fica fora do vitest.config.ts (o include de lá é só src/** e os .vitest. das funções): `npx vitest run` nunca a apanha.
const raiz = path.resolve(__dirname, "../..");
export default defineConfig({
  root: raiz,
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: [path.join(raiz, "src/test/setup.ts")],
    include: ["scripts/controlo-gestao/cg-analista-avaliar.dom.test.ts"],
    fileParallelism: false,
    testTimeout: 60 * 60_000,
    hookTimeout: 5 * 60_000,
  },
  resolve: { alias: { "@": path.join(raiz, "src") } },
});
