// Onde fica cada edifício no mapa «Ao vivo». As coordenadas do próprio edifício mandam. Sem elas, usa-se o ponto do código postal, pelo serviço de
// códigos postais da Olyvia (só vai o código postal, nunca nomes nem moradas). Esse ponto é aproximado e NUNCA se grava na ficha do edifício:
// é por lá que o check-in mede a distância do técnico, e um ponto aproximado podia barrá-lo.
import { useCallback, useEffect, useMemo, useState } from "react";
import { cp7DaMorada, emPortugal, pontosEnganados, type Lugar } from "@/components/bms/aovivo/regrasAoVivo";
import { geocodificarCp7, procurarCodigoPostal } from "@/lib/addresses/procurarCodigoPostal";
import type { Edificio } from "@/lib/bms/tipos";

type Guardado = [number, number, string] | null;
const CHAVE = "bms-codigos-postais", AO_MESMO_TEMPO = 6, ESPERA = 8_000;
/** Os códigos que o serviço diz não conhecer só se lembram até recarregar a página: podem passar a existir. */
const semPonto = new Set<string>();
const ler = (): Record<string, Guardado> => { try { const x: unknown = JSON.parse(sessionStorage.getItem(CHAVE) ?? "{}"); return x && typeof x === "object" ? (x as Record<string, Guardado>) : {}; } catch { return {}; } };
const guardar = (d: Record<string, Guardado>) => { try { sessionStorage.setItem(CHAVE, JSON.stringify(d)); } catch { /* sem espaço ou sem permissão: volta a perguntar da próxima vez */ } };

export function useLugares(edificios: readonly Edificio[] | undefined) {
  const [pontos, setPontos] = useState(ler), [falhas, setFalhas] = useState<ReadonlySet<string>>(new Set()), [vez, setVez] = useState(0);
  const precisos = useMemo(() => [...new Set((edificios ?? []).map((e) => cp7DaMorada(e.morada)).filter((x): x is string => !!x))].sort(), [edificios]);
  const chave = precisos.join(), repetir = useCallback(() => { setFalhas(new Set()); setVez((v) => v + 1); }, []);
  useEffect(() => {
    const falta = chave.split(",").filter((c) => c && !semPonto.has(c) && !ler()[c]), novos: Record<string, Guardado> = {}, mal = new Set<string>(); let vivo = true, i = 0;
    if (!falta.length) return;
    const pousar = () => { if (!vivo) return; guardar({ ...ler(), ...Object.fromEntries(Object.entries(novos).filter(([, p]) => p)) }); setPontos((a) => ({ ...a, ...novos })); setFalhas(new Set(mal)); };
    const relogio = setInterval(pousar, 250);
    const um = async (): Promise<void> => {
      while (vivo && i < falta.length) {
        const c = falta[i++]!;
        // o serviço não responde a nada: não se fica a insistir em cada um
        if (mal.size >= AO_MESMO_TEMPO && !Object.keys(novos).length) { mal.add(c); continue; }
        try {
          const p = await geocodificarCp7(c, AbortSignal.timeout?.(ESPERA)), m = p ? await procurarCodigoPostal(c) : null;
          novos[c] = p && emPortugal(p.lat, p.lng) ? [p.lat, p.lng, m?.concelho ?? ""] : null;
          if (!novos[c]) semPonto.add(c);
        } catch { mal.add(c); }
      }
    };
    void Promise.all(Array.from({ length: AO_MESMO_TEMPO }, um)).then(() => { clearInterval(relogio); pousar(); });
    return () => { vivo = false; clearInterval(relogio); };
  }, [chave, vez]);
  return useMemo(() => {
    const enganados = pontosEnganados(precisos.flatMap((c) => { const p = pontos[c]; return p ? [{ chave: c, lat: p[0], lng: p[1], concelho: p[2] }] : []; }));
    const lugares = new Map<string, Lugar>(), semLugar: Edificio[] = []; let aProcurar = 0, falhou = 0;
    for (const e of edificios ?? []) {
      const c = cp7DaMorada(e.morada), p = c ? pontos[c] : null, lat = Number(e.latitude), lng = Number(e.longitude);
      if (e.latitude != null && e.longitude != null && emPortugal(lat, lng)) lugares.set(e.id, { lat, lng, concelho: p?.[2] ?? "", certo: true });
      else if (p && c && enganados.has(c)) semLugar.push(e);
      else if (p) lugares.set(e.id, { lat: p[0], lng: p[1], concelho: p[2], certo: false });
      else if (c && falhas.has(c)) falhou++;
      else if (c && p === undefined) aProcurar++;
      else semLugar.push(e);
    }
    return { lugares, semLugar, aProcurar, falhou, repetir };
  }, [edificios, precisos, pontos, falhas, repetir]);
}
