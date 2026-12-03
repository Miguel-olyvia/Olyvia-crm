import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FOCO } from "@/components/negocio-metas/estilos";
import { configurarErp, useLigacaoErp, type Serie } from "@/emylia/erpToconline";

const CAMPOS = [
  { k: "client_id", l: "Identificador (client_id)", ph: "o «Identificador» do Dados API" },
  { k: "secret", l: "Segredo", ph: "o «Segredo» do Dados API", segredo: true },
  { k: "oauth_url", l: "Endereço OAuth", ph: "o endereço OAuth que vem no link do Dados API" },
  { k: "api_url", l: "Endereço da API", ph: "o endereço da API que vem no link do Dados API" },
] as const;
const OPCIONAIS = [
  { k: "serie_ft", l: "Série das faturas (prefixo)", ph: "vazio: a de omissão" },
  { k: "serie_nc", l: "Série das notas de crédito (prefixo)", ph: "vazio: a de omissão" },
  { k: "isencao", l: "Motivo das linhas a 0% (autoliquidação)", ph: "M31 ou M35" },
] as const;

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }) : "");

/**
 * 03/12/2026 (Rúben: «a Eticadata sai, passamos ao TOConline»): a ligação da empresa ao TOConline, no separador «Pagamentos». Os quatro
 * valores vêm de Empresa › Configurações › Dados API, no TOConline. Gravam-se no Vault pela Edge Function erp-toconline (o segredo nunca
 * volta ao ecrã) e a ligação testa-se logo: um token e as séries. Com ela, o Financeiro emite as faturas e as notas de crédito na Olyvia
 * e o servidor vê sozinho quando ficam pagas.
 */
export function LigacaoToconline({ org, pode }: { org: string; pode: boolean }) {
  const base = useId();
  const { ligacao, recarregar } = useLigacaoErp(org);
  const [v, setV] = useState<Record<string, string>>({});
  const [aGravar, setAGravar] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [series, setSeries] = useState<Serie[] | null>(null);
  const ligado = ligacao?.estado === "ligado";
  const valor = (k: string) => v[k] ?? (k === "api_url" ? ligacao?.api_url ?? "" : k === "serie_ft" ? ligacao?.serie_ft ?? "" : k === "serie_nc" ? ligacao?.serie_nc ?? "" : k === "isencao" ? ligacao?.isencao ?? "" : "");

  const gravar = async (e: FormEvent) => {
    e.preventDefault();
    setAGravar(true); setMsg(null);
    try {
      const corpo: Record<string, string> = {};
      for (const c of [...CAMPOS, ...OPCIONAIS]) corpo[c.k] = valor(c.k).trim();
      const r = await configurarErp(org, corpo);
      setSeries(r.series);
      setV({});
      setMsg({ ok: true, t: "Ligado ao TOConline. A ligação foi testada: o TOConline deu o acesso e as séries." });
    } catch (x) {
      setMsg({ ok: false, t: x instanceof Error ? x.message : "Não foi possível ligar ao TOConline." });
    } finally {
      setAGravar(false);
      recarregar();
    }
  };

  return (
    <section aria-label="TOConline" className="max-w-xl space-y-4 border-t border-border pt-6">
      <div className="space-y-1">
        <h3 className="text-[17px] font-semibold tracking-tight">TOConline</h3>
        <p className="text-[15px] text-muted-foreground">
          Com a empresa ligada, o Financeiro emite as faturas e as notas de crédito na Olyvia (saem certificadas no TOConline) e a Olyvia vê sozinha quando ficam pagas.
          Os valores estão no TOConline, em Empresa › Configurações › Dados API.
        </p>
        <p role="status" className="text-[15px]" data-testid="toconline-estado">
          {!ligacao || ligacao.estado === "por_ligar" ? "Ainda não ligado."
            : ligado ? `Ligado${ligacao.ligado_em ? ` desde ${quando(ligacao.ligado_em)}` : ""}.`
            : ligacao.estado === "erro" ? <span className="text-destructive">Com erro{ligacao.ultimo_erro_em ? ` (${quando(ligacao.ultimo_erro_em)})` : ""}: {ligacao.ultimo_erro}</span>
            : "Desligado."}
          {ligado && ligacao?.ultimo_erro && <span className="block text-sm text-muted-foreground">Último aviso ({quando(ligacao.ultimo_erro_em)}): {ligacao.ultimo_erro}</span>}
        </p>
      </div>
      <form onSubmit={gravar} className="space-y-3">
        {[...CAMPOS, ...OPCIONAIS].map((c) => {
          const id = `${base}-${c.k}`, segredo = "segredo" in c && c.segredo;
          return (
            <div key={c.k} className="space-y-1.5">
              <Label htmlFor={id} className="text-[15px]">{c.l}</Label>
              <Input id={id} type={segredo ? "password" : "text"} value={valor(c.k)} disabled={!pode || aGravar} autoComplete="off" spellCheck={false}
                placeholder={segredo && ligacao ? "guardado (escreva só para o trocar)" : c.ph}
                onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))} className="h-11 text-[15px]" />
            </div>
          );
        })}
        {!pode && <p className="text-sm text-muted-foreground">Só quem configura as Pessoas (pessoas.config) liga o TOConline.</p>}
        <Button type="submit" className={`min-h-11 ${FOCO}`} disabled={!pode || aGravar}>{aGravar ? "A ligar e a testar…" : ligacao ? "Gravar e testar a ligação" : "Ligar e testar"}</Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[15px] text-success" : "text-[15px] text-destructive"}>{msg.t}</p>}
      </form>
      {series && (
        <div className="space-y-1 text-[15px]">
          <p className="font-medium">Séries no TOConline</p>
          {series.length ? (
            <ul className="space-y-0.5">
              {series.map((s) => (
                <li key={s.id} className="tabular-nums">
                  {s.tipo} {s.prefixo}{s.omissao ? " · de omissão" : ""} · {s.at === "active" && s.atcud ? `comunicada à AT (ATCUD ${s.atcud})` : `AT: ${s.at || "por comunicar"}`}{s.ativa ? "" : " · inativa"}
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">Sem séries de faturas ou notas de crédito.</p>}
        </div>
      )}
    </section>
  );
}
