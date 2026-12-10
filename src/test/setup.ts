import "@testing-library/jest-dom";
import { vi } from "vitest";

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}


// 10/12 (desempenho): estudiosLazy, render/FotoRealistaLazy e Modelo3DProdutoLazy só partem o código (React.lazy) para o browser descarregar o Estúdio, o 3D e a
// prévia do portal quando se abrem. Nos testes, os mesmos componentes de forma síncrona, como antes (os testes desenham e procuram logo).
vi.mock("@/emylia/estudiosLazy", async () => {
  const [obra, plano, medidas, portal] = await Promise.all([
    import("@/emylia/estudioObra/EstudioObra"),
    import("@/emylia/estudioPlano/EstudioPlano"),
    import("@/emylia/estudioPlano/EstudioMedidas"),
    import("@/emylia/PortalCliente"),
  ]);
  return {
    EstudioObra: obra.EstudioObra,
    AbrirEstudioObra: obra.AbrirEstudioObra,
    EstudioPlano: plano.EstudioPlano,
    EstudioMedidas: medidas.EstudioMedidas,
    PortalCliente: portal.PortalCliente,
    AAbrir: () => null,
  };
});
vi.mock("@/emylia/render/FotoRealistaLazy", async () => ({ FotoRealista: (await import("@/emylia/render/FotoRealista")).FotoRealista }));
vi.mock("@/emylia/Modelo3DProdutoLazy", async () => ({ Modelo3DProduto: (await import("@/emylia/Modelo3DProduto")).Modelo3DProduto }));
