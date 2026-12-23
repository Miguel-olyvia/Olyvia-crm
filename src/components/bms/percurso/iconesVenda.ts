// O ícone de cada ação da venda e a cor de cada passo, iguais no Pipeline e no «Hoje».
import { BellRing, Calculator, CalendarClock, ClipboardCheck, HandCoins, PenLine, Phone, Ruler, Send, Smartphone, type LucideIcon } from "lucide-react";
import type { Tom } from "../pecas";
import type { PassoVenda, TipoSeguinte } from "../regrasFluxo";

export const TOM_PASSO: Record<PassoVenda, Tom> = { ligar: "aviso", levantamento: "ok", orcamento: "lilas", proposta: "azul", contrato: "pessego", servico: "menta" };
export const ICONE_SEGUINTE: Partial<Record<TipoSeguinte, LucideIcon>> = { ligar: Phone, via: Ruler, visita: CalendarClock, acesso: Smartphone, validar: ClipboardCheck, levantamento: Ruler, orcamento: Calculator, partilhar: Send, lembrar: BellRing, assinar: PenLine, pagamento: HandCoins };
