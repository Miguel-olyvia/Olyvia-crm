// BMG-Services (fase 1): a miniatura do edifício (compatibilidade). Passou a ser a fachada completa do protótipo, em
// components/bmg/FachadaEdificio.tsx (estilo, azulejo, varandas, cobertura, cor e céu).
import type { Maquete } from "@/hooks/bmg/tipos";
import { FachadaEdificio } from "../FachadaEdificio";

export function FachadaMiniatura({ m, className, titulo, semente }: { m: Maquete | null; className?: string; titulo?: string; semente?: string }) {
  return <FachadaEdificio m={m} semente={semente ?? titulo ?? "edificio"} nome={titulo} className={className} />;
}
