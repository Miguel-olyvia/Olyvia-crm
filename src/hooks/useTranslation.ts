import { useCallback } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useIdiomaForcado } from "@/contexts/IdiomaForcadoContext";
import { useTextosDeServicos } from "@/contexts/TextosDeServicosContext";
import { textosDeServicos } from "@/translations/textosDeServicos";
import { tabelaFundida } from "@/translations/tabelaFundida";
import { useLinguaCarregada } from "@/translations/carregarTraducoes";

type Language = 'en' | 'pt' | 'es' | 'fr' | 'de';

/**
 * `idioma` e opcional e serve so para ecras que escolhem a sua propria lingua
 * (o convite de admissao publico, pelo navegador); sem ele vale a lingua do
 * contexto, como sempre.
 */
export const useTranslation = (idioma?: Language) => {
  const { language: linguaDoContexto } = useLanguage();
  const idiomaForcado = useIdiomaForcado();
  const language = idioma ?? idiomaForcado ?? linguaDoContexto;
  // As empresas BMG falam de serviços, não de obras.
  const deServicos = useTextosDeServicos();
  // 10/12: no build as línguas vêm à parte; uma que ainda não está carregada carrega-se e o `t` muda quando chegar
  const versaoTextos = useLinguaCarregada(language);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const lang = language as Language;
      let translation =
        (deServicos && textosDeServicos[lang]?.[key]) ||
        tabelaFundida[lang]?.[key] ||
        tabelaFundida.en?.[key] ||
        key;

      // Replace parameters if provided (supports both {name} and {{name}} formats)
      if (params) {
        Object.entries(params).forEach(([paramKey, value]) => {
          // Replace {{name}} format
          translation = translation.replace(new RegExp(`\\{\\{${paramKey}\\}\\}`, 'g'), String(value));
          // Replace {name} format
          translation = translation.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
        });
      }

      return translation;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- versaoTextos: a tabela mudou (chegou uma língua)
    [language, versaoTextos, deServicos]
  );

  return { t, language };
};
