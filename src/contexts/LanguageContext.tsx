import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { carregarLingua } from '@/translations/carregarTraducoes';

type Language = 'en' | 'pt' | 'es' | 'fr' | 'de';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('language') as Language;
    return saved || 'pt';
  });

  useEffect(() => {
    localStorage.setItem('language', language);
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((lang: Language) => {
    // 10/12: no build cada língua vem à parte; troca-se quando os textos chegarem (com erro, troca na mesma e fica o inglês)
    carregarLingua(lang).catch((e) => console.warn(`Não foi possível carregar os textos em «${lang}»; fica o inglês.`, e))
      .finally(() => setLanguageState(lang));
  }, []);

  // Memoized so consumers of useLanguage() only see a new context value when
  // one of these actually changes, instead of on every LanguageProvider
  // render -- this is the outermost provider wrapping the whole app, so an
  // unmemoized value here forced every consumer everywhere to re-evaluate
  // on every render.
  const value = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};
