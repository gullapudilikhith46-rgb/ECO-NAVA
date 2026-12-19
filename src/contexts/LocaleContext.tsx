import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LocaleCode } from '../types/econova.ts';

const LOCALE_KEY = 'econova_locale_v1';
const THEME_KEY = 'econova_theme_v1';

const TRANSLATIONS: Record<LocaleCode, Record<string, string>> = {
  en: {
    overview: 'Overview',
    'food-donation': 'Food Donation',
    'demand-forecast': 'Demand Forecast',
    'waste-to-biogas': 'Waste-to-Biogas',
    'tracking-map': 'Tracking & Map',
    'donation-records': 'Donation Records',
    'ai-hub': 'AI Dispatch',
    signIn: 'Sign In',
    signUp: 'Create Account',
    signOut: 'Logout',
    heroHeadline:
      'Prioritize human consumption first. Convert unavoidable organics into clean biogas.',
    ctaFood: 'Donate Surplus Food',
    ctaBiogas: 'Convert Waste to Biogas',
    browseQueue: 'Browse Priority Queue',
    viewForecast: 'View Demand Forecast',
    liveImpact: 'Live Impact Counter',
    offlineBanner: 'Offline Mode — Actions queued locally and will auto-sync online.',
  },
  te: {
    overview: 'అవలోకనం',
    'food-donation': 'ఆహార దానం',
    'demand-forecast': 'డిమాండ్ అంచనా',
    'waste-to-biogas': 'బయోగ్యాస్',
    'tracking-map': 'ట్రాకింగ్ & మ్యాప్',
    'donation-records': 'రికార్డులు',
    'ai-hub': 'AI డిస్పాచ్',
    signIn: 'సైన్ ఇన్',
    signUp: 'ఖాతా తెరవండి',
    signOut: 'లాగ్ అవుట్',
    heroHeadline:
      'ముందుగా మానవ వినియోగానికి ఆహారాన్ని కాపాడండి. మిగిలిన సేంద్రీయ వ్యర్థాలను శుభ్రమైన బయోగ్యాస్‌గా మార్చండి.',
    ctaFood: 'మిగులు ఆహారం దానం చేయండి',
    ctaBiogas: 'వ్యర్థాలను బయోగ్యాస్‌గా మార్చండి',
    browseQueue: 'ప్రాధాన్యత క్యూ చూడండి',
    viewForecast: 'డిమాండ్ అంచనా చూడండి',
    liveImpact: 'లైవ్ ఇంపాక్ట్ కౌంటర్',
    offlineBanner: 'ఆఫ్‌లైన్ మోడ్ — చర్యలు స్థానికంగా సేవ్ అయ్యాయి, ఆన్‌లైన్ అయిన వెంటనే సింక్ అవుతాయి.',
  },
};

interface LocaleContextValue {
  locale: LocaleCode;
  darkMode: boolean;
  toggleLocale: () => void;
  toggleDarkMode: () => void;
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocale] = useState<LocaleCode>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem(LOCALE_KEY);
    return saved === 'te' ? 'te' : 'en';
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(THEME_KEY) === 'dark';
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', darkMode);
    document.documentElement.lang = locale === 'te' ? 'te' : 'en';
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
      window.localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      // Ignore storage quota issues
    }
  }, [darkMode, locale]);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => (prev === 'en' ? 'te' : 'en'));
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const t = useCallback(
    (key: string) => TRANSLATIONS[locale][key] ?? TRANSLATIONS.en[key] ?? key,
    [locale]
  );

  return (
    <LocaleContext.Provider value={{ locale, darkMode, toggleLocale, toggleDarkMode, t }}>
      {children}
    </LocaleContext.Provider>
  );
};

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      locale: 'en',
      darkMode: false,
      toggleLocale: () => {},
      toggleDarkMode: () => {},
      t: (key: string) => TRANSLATIONS.en[key] ?? key,
    };
  }
  return ctx;
}
