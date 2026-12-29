// «Não é de obra, é de serviços» (29/12): nas empresas BMG os textos do RH não falam de obra; na Mudelar ficam como sempre.
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { TextosDeServicosContext } from "@/contexts/TextosDeServicosContext";
import { useTranslation } from "@/hooks/useTranslation";
import { tabelaFundida } from "./tabelaFundida";
import { textosDeServicos } from "./textosDeServicos";

const Texto = ({ chave }: { chave: string }) => <p>{useTranslation().t(chave, { horas: 3 })}</p>;
const mostrar = (deServicos: boolean, chave: string) => {
  window.localStorage.setItem("language", "pt");
  render(<LanguageProvider><TextosDeServicosContext.Provider value={deServicos}><Texto chave={chave} /></TextosDeServicosContext.Provider></LanguageProvider>);
};

describe("textos de serviços", () => {
  it("na BMG diz «Serviços», com os parâmetros no sítio", () => {
    mostrar(true, "hr.relatorioMensal.totais.obra");
    expect(screen.getByText("Serviços: 3h")).toBeInTheDocument();
  });
  it("na Mudelar continua a dizer «Obra»", () => {
    mostrar(false, "hr.relatorioMensal.totais.obra");
    expect(screen.getByText("Obra: 3h")).toBeInTheDocument();
  });
  it("cada chave existe na tabela de sempre e o texto novo já não fala de obra", () => {
    for (const [chave, texto] of Object.entries(textosDeServicos.pt ?? {})) {
      expect(tabelaFundida.pt[chave], chave).toBeTruthy();
      expect(texto, chave).not.toMatch(/\bobras?\b/i);
    }
  });
});
