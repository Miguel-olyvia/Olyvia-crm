// BMG-Services (23/12): o botão «N decisões» das Equipas, da Agenda e da ficha do edifício. Abre as decisões do Comando num painel ao
// lado, sem sair do ecrã. Só para quem pode distribuir trabalho; as leituras começam depois de o ecrã abrir, para não o atrasar.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAprovar, useComando, useDispensadas, usePodeComando } from "@/hooks/bmg/useComando";
import { Feitos, ListaDecisoes } from "./pecasComando";
import { contar, decisoes, type Escolhas } from "./regrasComando";

export function BotaoDecisoes({ edificio }: { edificio?: { id: string; nome: string } }) {
  return usePodeComando() ? <Botao edificio={edificio} /> : null;
}

function Botao({ edificio }: { edificio?: { id: string; nome: string } }) {
  const [ativo, setAtivo] = useState(false), [aberto, setAberto] = useState(false), [esc, setEsc] = useState<Escolhas>({});
  useEffect(() => { const t = setTimeout(() => setAtivo(true), 800); return () => clearTimeout(t); }, []);
  const { dados: d } = useComando(ativo || aberto);
  const disp = useDispensadas(), ap = useAprovar();
  const id = edificio?.id;
  const ds = useMemo(() => (d ? decisoes(d, esc, id) : []).filter((x) => !disp.dispensadas.includes(x.id)), [d, esc, disp.dispensadas, id]);
  if (!d && !aberto) return null;
  const aqui = edificio ? " aqui" : "";
  return (
    <>
      <button type="button" className="cmd-btn" onClick={() => setAberto(true)} aria-haspopup="dialog" data-testid="bmg-botao-decisoes">
        <Sparkles className="h-4 w-4" aria-hidden="true" />{ds.length ? `${contar(ds.length, "decisão", "decisões")}${aqui}` : `Tudo tratado${aqui}`}
      </button>
      <Sheet open={aberto} onOpenChange={setAberto}>
        <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-lg">
          <div className="bmg-mod cmd-folha">
            <SheetHeader><SheetTitle>{edificio ? `Decisões em ${edificio.nome}` : "Decisões"}</SheetTitle><SheetDescription>{edificio ? "Só o que é deste edifício. " : ""}O que aprovar fica logo feito.</SheetDescription></SheetHeader>
            {d ? <ListaDecisoes d={d} ds={ds} esc={esc} setEsc={setEsc} ap={ap} disp={disp} /> : <p className="cmd-sub">A carregar…</p>}
            {d && !ds.length ? <p className="cmd-sub">Não há nada à espera de decisão{edificio ? " neste edifício" : ""}.</p> : null}
            <Feitos ap={ap} />
            <Link to="/edificios/comando" className="cmd-btn">Abrir o Comando</Link>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
