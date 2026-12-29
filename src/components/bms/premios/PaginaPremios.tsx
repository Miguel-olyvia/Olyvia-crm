// «Prémios» (29/12/2026): cada pessoa vê a sua carteira; quem gere vê também o painel de todos.
import { useSearchParams } from "react-router-dom";
import { useMeusPremios } from "@/hooks/bms/usePremiosBms";
import { BotaoSecundario, Cabecalho, Carregando, ErroLeitura, Pastilhas, Vazio } from "../pecas";
import { Carteira } from "./Carteira";
import { ExemploCarteira } from "./ExemploCarteira";
import { PainelPremios } from "./PainelPremios";

export function PaginaPremios() {
  const q = useMeusPremios(), [params, setParams] = useSearchParams(), d = q.data;
  // sem ficha não há carteira: quem gere cai logo no painel
  const v = params.get("v"), exemplo = !!d?.gere && v === "exemplo", painel = !!d?.gere && !exemplo && (v === "gerir" || (v !== "carteira" && !d.pessoa));
  return (
    <div className="space-y-6">
      <Cabecalho titulo="Prémios" descricao={painel ? "O que a equipa trouxe e o que há a pagar." : exemplo ? "O ponto de vista de um técnico que já trouxe clientes e colegas." : "Traz pessoas e clientes, e ganha com isso."}
        acoes={d?.gere ? <Pastilhas rotulo="Ver" valor={painel ? "gerir" : exemplo ? "exemplo" : "carteira"} aoMudar={(x) => setParams({ v: x }, { replace: true })} opcoes={[{ id: "carteira", nome: "A minha carteira" }, { id: "exemplo", nome: "Exemplo" }, { id: "gerir", nome: "Painel" }]} /> : undefined} />
      {painel ? <PainelPremios /> : d && exemplo ? <ExemploCarteira regras={d.regras} /> : d ? <Carteira dados={d} />
        : q.error ? <div className="space-y-4"><ErroLeitura erro={q.error} /><BotaoSecundario onClick={() => void q.refetch()}>Tentar outra vez</BotaoSecundario></div>
          : d === null ? <Vazio titulo="Falta ligar os prémios" texto="Assim que o SQL «BMG 55» correr na base, a carteira abre aqui." /> : <Carregando />}
    </div>
  );
}
