import "@testing-library/jest-dom";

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


// 2/12: no Gantt do Estúdio da obra, os serviços do mesmo ofício juntam-se numa linha fechada; os testes antigos contam com eles à vista
(globalThis as { __ganttGruposAbertos?: boolean }).__ganttGruposAbertos = true;
