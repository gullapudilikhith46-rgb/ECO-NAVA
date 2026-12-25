import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LocaleCode } from '../types/econova.ts';
import type { ExtendedLocaleCode, FontSizeOption } from '../types/v42.ts';

const LOCALE_KEY = 'econova_locale_v42';
const THEME_KEY = 'econova_theme_v1';
const CONTRAST_KEY = 'econova_contrast_v42';
const FONT_SIZE_KEY = 'econova_fontsize_v42';
const REDUCED_MOTION_KEY = 'econova_reduced_motion_v42';
const SIMPLE_MODE_KEY = 'econova_simple_mode_v42';

export const LANGUAGE_LABELS: Record<ExtendedLocaleCode, { native: string; english: string; bcp47: string }> = {
  en: { native: 'English', english: 'English', bcp47: 'en-IN' },
  te: { native: 'తెలుగు', english: 'Telugu', bcp47: 'te-IN' },
  hi: { native: 'हिन्दी', english: 'Hindi', bcp47: 'hi-IN' },
  ta: { native: 'தமிழ்', english: 'Tamil', bcp47: 'ta-IN' },
  kn: { native: 'ಕನ್ನಡ', english: 'Kannada', bcp47: 'kn-IN' },
};

const TRANSLATIONS: Record<ExtendedLocaleCode, Record<string, string>> = {
  en: {
    overview: 'Overview',
    'food-donation': 'Food Rescue',
    'demand-forecast': 'Forecast',
    'waste-to-biogas': 'Biogas',
    'tracking-map': 'Map',
    'donation-records': 'Ledger',
    'ai-hub': 'AI Dispatch',
    'v42-hub': 'v4.2 Hub',
    signIn: 'Sign In',
    signUp: 'Create Account',
    signOut: 'Logout',
    heroHeadline: 'Save edible food first. Turn organics into animal feed and clean biogas.',
    heroSub:
      'Role-based food rescue and organic waste diversion backed by category storage-duration safety rules—zero temperature sensors, real audit trails, and 5-language voice support.',
    ctaFood: 'Donate Surplus Food',
    ctaBiogas: 'Route to Biogas',
    ctaVoice: 'Start AI Voice Call',
    browseQueue: 'Browse Priority Queue',
    viewForecast: 'View Demand Forecast',
    liveImpact: 'Live Impact Totals',
    offlineBanner: 'Offline Mode — Drafts, OTPs & voice notes queued locally and will auto-sync.',
    readAloud: 'Read Aloud',
    simpleMode: 'Simple Mode',
    accessibility: 'Accessibility',
    donateSurplusFood: 'Donate Surplus Food',
    resetDemoData: 'Reset Demo Data',
  },
  te: {
    overview: 'అవలోకనం',
    'food-donation': 'ఆహార రెస్క్యూ',
    'demand-forecast': 'డిమాండ్ అంచనా',
    'waste-to-biogas': 'బయోగ్యాస్',
    'tracking-map': 'మ్యాప్',
    'donation-records': 'రికార్డులు',
    'ai-hub': 'AI డిస్పాచ్',
    'v42-hub': 'v4.2 హబ్',
    signIn: 'సైన్ ఇన్',
    signUp: 'ఖాతా తెరవండి',
    signOut: 'లాగ్ అవుట్',
    heroHeadline: 'ముందుగా తినదగిన ఆహారాన్ని కాపాడండి. మిగిలిన సేంద్రీయ వ్యర్థాలను పశుగ్రాసం మరియు బయోగ్యాస్‌గా మార్చండి.',
    heroSub:
      'వర్గం ఆధారిత నిల్వ-సమయ నిబంధనలతో నడిచే ఆహార రెస్క్యూ మరియు వ్యర్థాల నిర్వహణ వేదిక — 5 భాషల వాయిస్ సపోర్ట్‌తో.',
    ctaFood: 'మిగులు ఆహారం దానం చేయండి',
    ctaBiogas: 'బయోగ్యాస్‌కు మళ్లించండి',
    ctaVoice: 'AI వాయిస్ కాల్ ప్రారంభించండి',
    browseQueue: 'ప్రాధాన్యత క్యూ చూడండి',
    viewForecast: 'డిమాండ్ అంచనా చూడండి',
    liveImpact: 'లైవ్ ఇంపాక్ట్ లెక్కలు',
    offlineBanner: 'ఆఫ్‌లైన్ మోడ్ — డ్రాఫ్ట్‌లు, OTPలు & వాయిస్ నోట్లు స్థానికంగా సేవ్ అయ్యాయి.',
    readAloud: 'చదివి వినిపించండి',
    simpleMode: 'సాధారణ మోడ్',
    accessibility: 'సౌలభ్య సెట్టింగ్‌లు',
  },
  hi: {
    overview: 'सारांश',
    'food-donation': 'खाद्य बचाव',
    'demand-forecast': 'मांग अनुमान',
    'waste-to-biogas': 'बायोगैस',
    'tracking-map': 'मानचित्र',
    'donation-records': 'लेजर',
    'ai-hub': 'AI डिस्पैच',
    'v42-hub': 'v4.2 हब',
    signIn: 'साइन इन',
    signUp: 'खाता बनाएं',
    signOut: 'लॉग आउट',
    heroHeadline: 'पहले खाने योग्य भोजन बचाएं। शेष जैविक अपशिष्ट को पशु आहार और स्वच्छ बायोगैस में बदलें।',
    heroSub:
      'श्रेणी-आधारित भंडारण-अवधि सुरक्षा नियमों और 5-भाषा वॉइस सहायता के साथ वास्तविक ऑडिट ट्रेल वाला मंच।',
    ctaFood: 'अतिरिक्त भोजन दान करें',
    ctaBiogas: 'बायोगैस के लिए भेजें',
    ctaVoice: 'AI वॉइस कॉल शुरू करें',
    browseQueue: 'प्राथमिकता कतार देखें',
    viewForecast: 'मांग अनुमान देखें',
    liveImpact: 'लाइव प्रभाव गणना',
    offlineBanner: 'ऑफ़लाइन मोड — ड्राफ्ट, OTP और वॉइस नोट स्थानीय रूप से सहेजे गए हैं।',
    readAloud: 'पढ़कर सुनाएं',
    simpleMode: 'सरल मोड',
    accessibility: 'सुलभता',
  },
  ta: {
    overview: 'சுருக்கம்',
    'food-donation': 'உணவு மீட்பு',
    'demand-forecast': 'தேவை கணிப்பு',
    'waste-to-biogas': 'பயோகேஸ்',
    'tracking-map': 'வரைபடம்',
    'donation-records': 'பதிவேடு',
    'ai-hub': 'AI அனுப்பல்',
    'v42-hub': 'v4.2 மையம்',
    signIn: 'உள்நுழைக',
    signUp: 'கணக்கு உருவாக்க',
    signOut: 'வெளியேறு',
    heroHeadline: 'உண்ணக்கூடிய உணவை முதலில் பாதுகாக்கவும். கரிமக் கழிவுகளை கால்நடை தீவனம் மற்றும் பயோகேஸாக மாற்றவும்.',
    heroSub:
      'வகை-அடிப்படையிலான சேமிப்பு-கால பாதுகாப்பு விதிகளும் 5 மொழி குரல் உதவியும் கொண்ட உணவு மீட்பு தளம்.',
    ctaFood: 'உணவு தானம் செய்க',
    ctaBiogas: 'பயோகேஸிற்கு அனுப்புக',
    ctaVoice: 'AI குரல் அழைப்பு',
    browseQueue: 'முன்னுரிமை வரிசை',
    viewForecast: 'தேவை கணிப்பைப் பார்க்கவும்',
    liveImpact: 'நேரடி தாக்க கணக்கு',
    offlineBanner: 'ஆஃப்லைன் பயன்முறை — வரைவுகள் மற்றும் OTPகள் உள்ளூரில் சேமிக்கப்பட்டுள்ளன.',
    readAloud: 'வாசித்துக் காட்டு',
    simpleMode: 'எளிய முறை',
    accessibility: 'அணுகல்தன்மை',
  },
  kn: {
    overview: 'ಅವಲೋಕನ',
    'food-donation': 'ಆಹಾರ ರಕ್ಷಣೆ',
    'demand-forecast': 'ಬೇಡಿಕೆ ಮುನ್ಸೂಚನೆ',
    'waste-to-biogas': 'ಬಯೋಗ್ಯಾಸ್',
    'tracking-map': 'ನಕ್ಷೆ',
    'donation-records': 'ಲೆಡ್ಜರ್',
    'ai-hub': 'AI ರವಾನೆ',
    'v42-hub': 'v4.2 ಹಬ್',
    signIn: 'ಸೈನ್ ಇನ್',
    signUp: 'ಖಾತೆ ತೆರೆಯಿರಿ',
    signOut: 'ಲಾಗ್ ಔಟ್',
    heroHeadline: 'ಮೊದಲು ತಿನ್ನಬಹುದಾದ ಆಹಾರವನ್ನು ಉಳಿಸಿ. ಉಳಿದ ಸಾವಯವ ತ್ಯಾಜ್ಯವನ್ನು ಪಶು ಆಹಾರ ಮತ್ತು ಬಯೋಗ್ಯಾಸ್ ಆಗಿ ಪರಿವರ್ತಿಸಿ.',
    heroSub:
      'ವರ್ಗ-ಆಧಾರಿತ ಸಂಗ್ರಹಣೆ ಅವಧಿ ಸುರಕ್ಷತಾ ನಿಯಮಗಳು ಮತ್ತು 5 ಭಾಷೆಗಳ ಧ್ವನಿ ಬೆಂಬಲದೊಂದಿಗೆ ಆಹಾರ ರಕ್ಷಣಾ ವೇದಿಕೆ.',
    ctaFood: 'ಹೆಚ್ಚುವರಿ ಆಹಾರ ದಾನ ಮಾಡಿ',
    ctaBiogas: 'ಬಯೋಗ್ಯಾಸ್‌ಗೆ ಕಳುಹಿಸಿ',
    ctaVoice: 'AI ಧ್ವನಿ ಕರೆ ಪ್ರಾರಂಭಿಸಿ',
    browseQueue: 'ಆದ್ಯತಾ ಸರತಿ ನೋಡಿ',
    viewForecast: 'ಬೇಡಿಕೆ ಮುನ್ಸೂಚನೆ ನೋಡಿ',
    liveImpact: 'ನೇರ ಪ್ರಭಾವ ಗಣನೆ',
    offlineBanner: 'ಆಫ್‌ಲೈನ್ ಮೋಡ್ — ಡ್ರಾಫ್ಟ್‌ಗಳು ಮತ್ತು OTP ಗಳನ್ನು ಸ್ಥಳೀಯವಾಗಿ ಉಳಿಸಲಾಗಿದೆ.',
    readAloud: 'ಓದಿ ಕೇಳಿಸಿ',
    simpleMode: 'ಸರಳ ಮೋಡ್',
    accessibility: 'ಸುಲಭ ಬಳಕೆ',
  },
};

interface LocaleContextValue {
  /** Legacy en|te view kept for backwards compatibility with existing modules. */
  locale: LocaleCode;
  language: ExtendedLocaleCode;
  darkMode: boolean;
  highContrast: boolean;
  fontSize: FontSizeOption;
  reducedMotion: boolean;
  simpleMode: boolean;
  toggleLocale: () => void;
  setLanguage: (lang: ExtendedLocaleCode) => void;
  toggleDarkMode: () => void;
  toggleHighContrast: () => void;
  setFontSize: (size: FontSizeOption) => void;
  toggleReducedMotion: () => void;
  toggleSimpleMode: () => void;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

const LANG_ORDER: ExtendedLocaleCode[] = ['en', 'te', 'hi', 'ta', 'kn'];

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<ExtendedLocaleCode>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem(LOCALE_KEY) as ExtendedLocaleCode | null;
    return saved && LANG_ORDER.includes(saved) ? saved : 'en';
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(THEME_KEY) === 'dark';
  });

  const [highContrast, setHighContrast] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(CONTRAST_KEY) === 'true';
  });

  const [fontSize, setFontSizeState] = useState<FontSizeOption>(() => {
    if (typeof window === 'undefined') return 'md';
    const s = window.localStorage.getItem(FONT_SIZE_KEY);
    return s === 'sm' || s === 'md' || s === 'lg' || s === 'xl' ? s : 'md';
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(REDUCED_MOTION_KEY) === 'true';
  });

  const [simpleMode, setSimpleMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SIMPLE_MODE_KEY) === 'true';
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.classList.toggle('high-contrast', highContrast);
    root.classList.toggle('reduced-motion', reducedMotion);
    root.classList.toggle('simple-mode', simpleMode);
    root.setAttribute('data-font-size', fontSize);
    root.lang = language;
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
      window.localStorage.setItem(LOCALE_KEY, language);
      window.localStorage.setItem(CONTRAST_KEY, String(highContrast));
      window.localStorage.setItem(FONT_SIZE_KEY, fontSize);
      window.localStorage.setItem(REDUCED_MOTION_KEY, String(reducedMotion));
      window.localStorage.setItem(SIMPLE_MODE_KEY, String(simpleMode));
    } catch {
      // Ignore storage quota issues
    }
  }, [darkMode, highContrast, reducedMotion, simpleMode, fontSize, language]);

  const setLanguage = useCallback((lang: ExtendedLocaleCode) => {
    setLanguageState(lang);
  }, []);

  const toggleLocale = useCallback(() => {
    setLanguageState((prev) => {
      const idx = LANG_ORDER.indexOf(prev);
      return LANG_ORDER[(idx + 1) % LANG_ORDER.length];
    });
  }, []);

  const toggleDarkMode = useCallback(() => setDarkMode((prev) => !prev), []);
  const toggleHighContrast = useCallback(() => setHighContrast((prev) => !prev), []);
  const setFontSize = useCallback((size: FontSizeOption) => setFontSizeState(size), []);
  const toggleReducedMotion = useCallback(() => setReducedMotion((prev) => !prev), []);
  const toggleSimpleMode = useCallback(() => setSimpleMode((prev) => !prev), []);

  const speakText = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = LANGUAGE_LABELS[language].bcp47;
        utter.rate = simpleMode ? 0.88 : 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // Browser speech synthesis unavailable
      }
    },
    [language, simpleMode]
  );

  const stopSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }, []);

  const t = useCallback(
    (key: string) => TRANSLATIONS[language][key] ?? TRANSLATIONS.en[key] ?? key,
    [language]
  );

  const locale: LocaleCode = language === 'te' ? 'te' : 'en';

  return (
    <LocaleContext.Provider
      value={{
        locale,
        language,
        darkMode,
        highContrast,
        fontSize,
        reducedMotion,
        simpleMode,
        toggleLocale,
        setLanguage,
        toggleDarkMode,
        toggleHighContrast,
        setFontSize,
        toggleReducedMotion,
        toggleSimpleMode,
        speakText,
        stopSpeaking,
        t,
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
};

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      locale: 'en',
      language: 'en',
      darkMode: false,
      highContrast: false,
      fontSize: 'md',
      reducedMotion: false,
      simpleMode: false,
      toggleLocale: () => {},
      setLanguage: () => {},
      toggleDarkMode: () => {},
      toggleHighContrast: () => {},
      setFontSize: () => {},
      toggleReducedMotion: () => {},
      toggleSimpleMode: () => {},
      speakText: () => {},
      stopSpeaking: () => {},
      t: (key: string) => TRANSLATIONS.en[key] ?? key,
    };
  }
  return ctx;
}
