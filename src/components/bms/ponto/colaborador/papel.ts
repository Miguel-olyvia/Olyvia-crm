// O papel que a base dá a quem só marca o ponto (migração 20270175000000). Ficheiro leve: é lido no arranque da app.
import { useCompanyOpcional } from "@/contexts/CompanyContext";

export const PAPEL_SO_PONTO = "colaborador_ponto";
/** Fora do CompanyProvider (testes, páginas soltas) não é. */
export const useSoPonto = (): boolean => useCompanyOpcional()?.userType === PAPEL_SO_PONTO;
