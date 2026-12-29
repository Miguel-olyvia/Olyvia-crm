// 29/12 (Rúben: «não é de obra, é de serviços»): os textos do RH que falam de obra, ditos à maneira de uma empresa de serviços. Só valem
// nas empresas BMG (TextosDeServicosContext). Só as chaves que mudam: as outras vêm da tabela de sempre. Apenas en/pt; nas outras línguas
// fica o texto que já tinham.
export const textosDeServicos: Partial<Record<string, Record<string, string>>> = {
  pt: {
    "hr.oficiosObra.titulo": "Ofícios",
    "hr.oficiosObra.custoHora": "Custo por hora em serviço: {valor} € ({origem}).",
    "hr.oficiosObra.erroLer": "Não foi possível ler os ofícios.",
    "hr.oficiosObra.erroGravar": "Não foi possível gravar os ofícios.",
    "hr.cargos.tecnico.coluna": "Técnico / Ofícios",
    "hr.cargos.tecnico.marca": "Técnico",
    "hr.cargos.tecnico.oficios": "Ofícios do cargo",
    "hr.cargos.tecnico.erroGravar": "O cargo foi gravado, mas não a marca de técnico e os ofícios.",
    "hr.relatorioMensal.coluna.obra": "Serviço",
    "hr.relatorioMensal.totais.obra": "Serviços: {horas}h",
    "hr.relatorioMensal.obras.titulo": "Serviços do mês",
    "hr.relatorioMensal.obras.registar": "Registar serviço",
    "hr.relatorioMensal.obras.vazio": "Sem serviços registados este mês.",
    "hr.relatorioMensal.obras.anuladaEtiqueta": "Anulado",
    "hr.relatorioMensal.obras.motivoAnulacao": "Motivo para anular este serviço",
    "hr.relatorioMensal.obras.anulada": "Serviço anulado",
    "hr.relatorioMensal.obras.registada": "Serviço registado",
    "hr.relatorioMensal.obras.campo.descricao": "Serviço / referência",
    "hr.locais.tipos.obra": "Local de serviço",
    "rhCustos.comissao.evento.fim_obra": "no fim do serviço",
    "rhCustos.comissao.pendente.sem_margem_real": "sem custo real do serviço",
  },
  en: {
    "hr.oficiosObra.titulo": "Trades",
    "hr.oficiosObra.custoHora": "Hourly cost on service: {valor} € ({origem}).",
    "hr.oficiosObra.erroLer": "Could not read the trades.",
    "hr.oficiosObra.erroGravar": "Could not save the trades.",
    "hr.locais.tipos.obra": "Service site",
  },
};
