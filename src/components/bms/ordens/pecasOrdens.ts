// As peças comuns, juntas para as janelas das ordens, e os serviços por onde se escolhe quando a ordem é para o edifício todo.
import { SERVICOS } from "@/lib/bms/tipos";
export { BotaoLigeiro, Campo, Carregando, Chip, ErroLeitura, Etiqueta, Pastilhas, TOM } from "../pecas";
export const OPCOES_SERVICO_ORDEM = SERVICOS.map((s) => ({ id: s.id, nome: s.nome }));
