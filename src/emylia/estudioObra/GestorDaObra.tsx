// 14/12 (Rúben: «divide as obras por dois gestores, a Adriana para obras do norte e o Mário para obras de Lisboa»).
// O cartão por baixo do pulso, antes do supervisor: quem gere a obra, o botão «Ligar» (tel:) e, para quem planeia a obra, escolher ou
// mudar a pessoa do RH. Fica no «Responsável de obra» do negócio (gestorObra.ts): o nome, que os avisos dos agentes usam, e a pessoa.
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Phone, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lerPessoaLigada, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { podeNeg } from "../permissoes";
import { eGestorDaOrg, gestorDaObra, souGestorDe } from "../gestorObra";
import { useReduzir } from "../movimento";
import { EscolherPessoaRh, telDe, type CandidatoSupervisor } from "./SupervisorDaObra";

const CARGO_DE_GESTAO = /gestor|gestora|diretor de obra|diretora de obra|director de obra|coordenador|coordenadora/i;

export function GestorDaObra({ ctx, d, embutido = false }: { ctx: Ctx; d: Negocio; /** 14/12: dentro do cartão comum com o supervisor (sem borda própria) */ embutido?: boolean }) {
  const { S, A, run } = ctx;
  const reduzir = useReduzir();
  const planeia = podeNeg(S.role, "obra.planear");
  const [escolher, setEscolher] = useState(false);
  const g = gestorDaObra(d);
  const tel = telDe(g?.tel);
  const eu = souGestorDe(d, lerPessoaLigada());
  const escolherPessoa = (x: CandidatoSupervisor | null) => {
    run(() => A.gestorObra(d.id, x ? { id: x.id, nome: x.nome, tel: x.tel } : null));
    setEscolher(false);
  };
  if (!g && !planeia) return null;

  return (
    <section aria-label="Gestor da obra" className={cn("min-w-0 p-3 sm:p-4", !embutido && "rounded-3xl cartao")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", g ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")} aria-hidden="true">
          <UserCog className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Gestor da obra</p>
          {g ? (
            <>
              <p className="truncate text-[15px] font-semibold">{g.nome}{eu && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">é você</span>}</p>
              <p className="text-sm text-muted-foreground">Recebe os avisos dos agentes</p>
            </>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-muted-foreground">Sem gestor</p>
              <p className="text-sm text-muted-foreground">Quem escolher recebe os avisos dos agentes</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {g && !eu && tel && <Button asChild className="min-h-11 rounded-full"><a href={`tel:${tel}`} aria-label={`Ligar a ${g.nome}, ${tel}`}><Phone className="mr-1.5 h-4 w-4" aria-hidden="true" />Ligar<span className="ml-1.5 hidden font-normal tabular-nums opacity-85 sm:inline">{tel}</span></a></Button>}
          {planeia && <Button type="button" variant={g ? "ghost" : "default"} className="min-h-11 rounded-full" aria-expanded={escolher} onClick={() => setEscolher((x) => !x)}>{g ? "Mudar" : "Atribuir gestor"}</Button>}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {planeia && escolher && (
          <motion.div initial={reduzir ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <EscolherPessoaRh atual={g?.id ?? null} escolher={escolherPessoa} fechar={() => setEscolher(false)}
              opcoes={{ primeiro: (x) => eGestorDaOrg(x.id) || CARGO_DE_GESTAO.test(x.cargo ?? ""), tituloPrimeiro: "Gestores de obra", tirar: "Tirar o gestor",
                nota: "O gestor recebe os avisos dos agentes desta obra. Para planear, a conta precisa de um perfil com negocios.obra.planear." }} />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
