// A folha A4 da proposta, igual à que a BMG Services já envia. Abre-se só quando se pede o PDF: o gerador é pesado.
import { Document, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";
import { eUnica } from "../regrasPercurso";
import marca from "./bmg-services.png";
import { EMISSORES, MORADA_DA_CASA, TELEFONE_DA_CASA, diaCurto, limpo, linhasPdf, pontosPdf, quantia, textosPdf, type EmissorId, type PropostaPdf } from "./regrasPdf";

const AZUL = "#0000ff", NOITE = "#191970", LARANJA = "#c2410c";
const e = StyleSheet.create({
  folha: { paddingTop: 14, paddingBottom: 34, paddingHorizontal: 9, fontFamily: "Helvetica", fontSize: 7, color: "#000", lineHeight: 1.3 },
  caixa: { borderWidth: 1, borderColor: AZUL }, forte: { fontFamily: "Helvetica-Bold" },
  selo: { alignSelf: "flex-end", width: 98, paddingVertical: 4, textAlign: "center", fontSize: 8, color: "#fff", fontFamily: "Helvetica-Bold" },
  topo: { marginTop: 9, height: 37, paddingHorizontal: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  partes: { marginTop: 13, minHeight: 134, flexDirection: "row", paddingVertical: 6 },
  rotulo: { width: 78, textAlign: "right", paddingRight: 5 },
  cabeca: { flexDirection: "row", backgroundColor: NOITE, color: "#fff", fontFamily: "Helvetica-Bold", paddingVertical: 3, marginHorizontal: 6 },
  linha: { flexDirection: "row", marginHorizontal: 6, paddingTop: 6 },
  servico: { width: 84, paddingLeft: 2, paddingRight: 4 }, desc: { flex: 1, paddingRight: 8 }, qtd: { width: 54, textAlign: "right" }, num: { width: 66, textAlign: "right" }, iva: { width: 40, textAlign: "right", paddingRight: 3 },
  total: { flexDirection: "row", justifyContent: "flex-end", backgroundColor: NOITE, borderWidth: 1, borderColor: AZUL, color: "#fff", fontSize: 11, paddingVertical: 4, paddingHorizontal: 4 },
  rodape: { position: "absolute", top: 818, fontSize: 6.5, color: "#555" },
});

export function FolhaPdf({ p, emissor }: { p: PropostaPdf; emissor: EmissorId }) {
  const casa = EMISSORES.find((x) => x.id === emissor)!, c = p.cliente, linhas = linhasPdf(p), textos = textosPdf(p), iva = quantia(p.valor.iva_taxa), assunto = [limpo(p.titulo), p.edificio && p.edificio !== p.titulo ? limpo(p.edificio) : ""].filter(Boolean).join(", ");
  const dados: [string, string][] = [["Morada:", limpo(c.morada)], ["NIF:", limpo(c.nif)], ["Telefone:", limpo(c.telefone)], ["Email:", limpo(c.email)]];
  return (
    <Document title={`Proposta ${p.referencia ?? ""}`.trim()} author="BMG Services" language="pt-PT">
      <Page size="A4" style={e.folha}>
        <Text style={[e.rodape, { left: 14 }]} fixed>{p.referencia ? `Proposta ${p.referencia}` : "Minuta"}</Text>
        <Text style={[e.rodape, { right: 14, width: 80, textAlign: "right" }]} fixed render={({ pageNumber, totalPages }) => (totalPages > 1 ? `${pageNumber} de ${totalPages}` : "")} />
        <Text style={[e.selo, { backgroundColor: p.referencia ? AZUL : LARANJA }]}>{p.referencia ? "ORIGINAL" : "MINUTA"}</Text>
        <View style={[e.caixa, e.topo]}>
          <Text style={[e.forte, { fontSize: 14 }]}>Proposta N/Ref: <Text style={p.referencia ? {} : { color: LARANJA }}>{p.referencia ?? "A CONFIRMAR"}</Text></Text>
          <Text style={{ fontSize: 11 }}>Data: {diaCurto(p.data)}</Text>
        </View>
        <View style={[e.caixa, e.partes]}>
          <View style={{ width: 236, paddingLeft: 26 }}>
            <Image src={marca} style={{ width: 140, marginLeft: -2, marginBottom: 2 }} />
            <Text style={e.forte}>{casa.nome}</Text>
            {MORADA_DA_CASA.map((x) => <Text key={x}>{x}</Text>)}
            <Text>NIF: {casa.nif}</Text>
            <Text>Telef. {TELEFONE_DA_CASA}</Text>
          </View>
          <View style={{ flex: 1, paddingTop: 24, paddingRight: 10, fontSize: 8 }}>
            <View style={{ flexDirection: "row", marginBottom: 9 }}><Text style={e.rotulo}>Exmo./a(s) Sr./a(s):</Text><Text style={[e.forte, { flex: 1 }]}>{limpo(c.nome)}</Text></View>
            {dados.map(([r, t]) => <View key={r} style={{ flexDirection: "row", marginBottom: r === "Morada:" ? 9 : 1 }}><Text style={e.rotulo}>{r}</Text><Text style={{ flex: 1 }}>{t}</Text></View>)}
          </View>
        </View>
        <View style={[e.caixa, { alignSelf: "center", width: 268, marginTop: 4, paddingVertical: 2 }]}><Text style={{ fontSize: 10, textAlign: "center" }}>Mapa de Quantidades</Text></View>
        <View style={[e.caixa, { flexDirection: "row", marginTop: 5, fontSize: 9 }]}>
          <Text style={{ width: 42, padding: 2, borderRightWidth: 1, borderColor: AZUL }}>Assunto:</Text><Text style={{ flex: 1, padding: 2, paddingLeft: 5 }}>{assunto}</Text>
        </View>
        <View style={{ minHeight: 224, marginTop: 11, paddingBottom: 10 }}>
          <View style={e.cabeca} fixed><Text style={e.servico}>Serviço</Text><Text style={e.desc}>Descrição</Text><Text style={e.qtd}>Qtd. | Un</Text><Text style={e.num}>Pr. Unit.</Text><Text style={e.num}>V. Líquido</Text><Text style={e.iva}>% Imp.</Text></View>
          {linhas.map((l, i) => (
            <View key={i} style={l.valor == null ? [e.linha, { paddingTop: 2 }] : e.linha} wrap={false}>
              <Text style={e.servico}>{l.servico}</Text>
              <View style={e.desc}>{l.valor == null ? <Text>{[l.titulo, ...l.notas].join(" · ")}</Text> : <><Text>{l.titulo.toLocaleUpperCase("pt-PT")}</Text>{l.notas.map((n, k) => <Text key={k}>{n}</Text>)}</>}</View>
              <Text style={e.qtd}>{l.valor == null ? "" : "1,000 Un"}</Text><Text style={e.num}>{l.valor == null ? "" : quantia(l.valor)}</Text><Text style={e.num}>{l.valor == null ? "" : quantia(l.valor)}</Text><Text style={e.iva}>{l.valor == null ? "" : iva}</Text>
            </View>
          ))}
          {textos.map((t, i) => <View key={i} style={e.linha}><Text style={e.servico} /><Text style={[e.desc, { maxWidth: 330 }]}>{t}</Text></View>)}
        </View>
        <View style={e.total} wrap={false}><Text style={{ marginRight: 28 }}>{eUnica(p.valor.periodicidade) ? "Total:" : "Total por mês:"}</Text><Text>{quantia(p.valor.valor_mes)}€</Text></View>
        <View style={{ paddingHorizontal: 5, paddingTop: 10, fontSize: 8.2, lineHeight: 1.2 }}>
          {pontosPdf(p).map((x) => <View key={x.titulo} style={{ marginBottom: 8 }}><Text minPresenceAhead={12}>{x.titulo}</Text><Text>{x.texto}</Text></View>)}
        </View>
        <View wrap={false} style={{ marginTop: 14 }}>
          <View style={[e.caixa, { paddingVertical: 3 }]}><Text style={[e.forte, { fontSize: 9.5, textAlign: "center", textDecoration: "underline" }]}>ACEITAÇÃO DA PROPOSTA</Text></View>
          <View style={[e.caixa, { marginTop: 3, height: 74, padding: 3, fontSize: 10, justifyContent: "space-between" }]}><Text>Cliente:</Text><Text>Data:</Text><Text>Assinatura:</Text></View>
        </View>
      </Page>
    </Document>
  );
}

export const fazerPdf = (p: PropostaPdf, emissor: EmissorId): Promise<Blob> => pdf(<FolhaPdf p={p} emissor={emissor} />).toBlob();
