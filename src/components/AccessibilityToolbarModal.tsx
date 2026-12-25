import React, { useEffect } from 'react';
import {
  Contrast,
  Eye,
  Languages,
  Moon,
  Sun,
  Type,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { LANGUAGE_LABELS, useLocale } from '../contexts/LocaleContext';
import type { ExtendedLocaleCode, FontSizeOption } from '../types/v42';

interface AccessibilityToolbarModalProps {
  open: boolean;
  onClose: () => void;
}

const FONT_OPTIONS: { id: FontSizeOption; label: string; sample: string }[] = [
  { id: 'sm', label: 'Small', sample: 'A' },
  { id: 'md', label: 'Default', sample: 'A' },
  { id: 'lg', label: 'Large', sample: 'A' },
  { id: 'xl', label: 'Extra', sample: 'A' },
];

export const AccessibilityToolbarModal: React.FC<AccessibilityToolbarModalProps> = ({
  open,
  onClose,
}) => {
  const {
    language,
    darkMode,
    highContrast,
    fontSize,
    reducedMotion,
    simpleMode,
    setLanguage,
    toggleDarkMode,
    toggleHighContrast,
    setFontSize,
    toggleReducedMotion,
    toggleSimpleMode,
    speakText,
    stopSpeaking,
    t,
  } = useLocale();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202B25]/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Accessibility and language preferences"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#15221C] border border-[#D4E4D8] dark:border-[#274035] shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#D4E4D8] dark:border-[#274035] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#202B25] dark:text-[#F2F8F3]">
              {t('accessibility')} &amp; Languages
            </h2>
            <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0] mt-0.5">
              Customize display contrast, reading size, motion, 5-language support, and Simple Mode.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close accessibility preferences"
            className="p-2 rounded-xl text-[#4B6054] hover:bg-[#F2F8F3] dark:hover:bg-[#1C2D25] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-Language Switcher */}
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3]">
            <Languages className="w-4 h-4 text-[#146B45] dark:text-[#A8D96C]" />
            <span>Language (EN / TE / HI / TA / KN)</span>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {(Object.keys(LANGUAGE_LABELS) as ExtendedLocaleCode[]).map((code) => {
              const info = LANGUAGE_LABELS[code];
              const active = language === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLanguage(code)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#146B45] text-white border-[#146B45]'
                      : 'bg-[#F2F8F3] dark:bg-[#1C2D25] text-[#202B25] dark:text-[#F2F8F3] border-[#D4E4D8] dark:border-[#274035] hover:border-[#20A66A]'
                  }`}
                >
                  <div>{info.native}</div>
                  <div className={`text-[10px] font-normal ${active ? 'text-[#A8D96C]' : 'opacity-70'}`}>
                    {info.english}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Mode Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="flex items-center justify-between p-3.5 rounded-2xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              {darkMode ? <Moon className="w-4 h-4 text-[#A8D96C]" /> : <Sun className="w-4 h-4 text-[#146B45]" />}
              <span>{darkMode ? 'Dark Mode' : 'Light Mode'}</span>
            </span>
            <span className="text-xs font-medium text-[#146B45] dark:text-[#A8D96C]">
              {darkMode ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleHighContrast}
            className="flex items-center justify-between p-3.5 rounded-2xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              <Contrast className="w-4 h-4 text-[#146B45] dark:text-[#A8D96C]" />
              <span>High Contrast</span>
            </span>
            <span className="text-xs font-medium text-[#146B45] dark:text-[#A8D96C]">
              {highContrast ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleReducedMotion}
            className="flex items-center justify-between p-3.5 rounded-2xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              <Wind className="w-4 h-4 text-[#146B45] dark:text-[#A8D96C]" />
              <span>Reduced Motion</span>
            </span>
            <span className="text-xs font-medium text-[#146B45] dark:text-[#A8D96C]">
              {reducedMotion ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleSimpleMode}
            className="flex items-center justify-between p-3.5 rounded-2xl border border-[#D4E4D8] dark:border-[#274035] bg-[#F2F8F3] dark:bg-[#1C2D25] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              <Eye className="w-4 h-4 text-[#146B45] dark:text-[#A8D96C]" />
              <span>{t('simpleMode')}</span>
            </span>
            <span className="text-xs font-medium text-[#146B45] dark:text-[#A8D96C]">
              {simpleMode ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        {/* Font Size Switcher */}
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3]">
            <Type className="w-4 h-4 text-[#146B45] dark:text-[#A8D96C]" />
            <span>Reading Size</span>
          </p>
          <div className="grid grid-cols-4 gap-2">
            {FONT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFontSize(opt.id)}
                className={`py-2 px-3 rounded-xl border font-semibold cursor-pointer transition-colors ${
                  fontSize === opt.id
                    ? 'bg-[#146B45] text-white border-[#146B45]'
                    : 'bg-[#F2F8F3] dark:bg-[#1C2D25] text-[#202B25] dark:text-[#F2F8F3] border-[#D4E4D8] dark:border-[#274035]'
                }`}
              >
                <span
                  className={
                    opt.id === 'sm'
                      ? 'text-xs'
                      : opt.id === 'md'
                      ? 'text-sm'
                      : opt.id === 'lg'
                      ? 'text-base'
                      : 'text-lg'
                  }
                >
                  {opt.sample}
                </span>
                <span className="block text-[10px] font-normal mt-0.5">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Browser Read-Aloud Preview for Simple / Low-Literacy Mode */}
        <div className="rounded-2xl bg-[#F2F8F3] dark:bg-[#1C2D25] border border-[#D4E4D8] dark:border-[#274035] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-sm">
            <p className="text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3]">
              Browser Read-Aloud ({LANGUAGE_LABELS[language].native})
            </p>
            <p className="text-xs text-[#4B6054] dark:text-[#B6CBC0] mt-0.5">
              Reads page headlines and key actions aloud using built-in browser speech.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => speakText(t('heroHeadline'))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#146B45] text-white text-xs font-semibold hover:bg-[#0F5234] cursor-pointer whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{t('readAloud')}</span>
            </button>
            <button
              type="button"
              onClick={stopSpeaking}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4E4D8] dark:border-[#274035] text-xs font-semibold text-[#202B25] dark:text-[#F2F8F3] cursor-pointer whitespace-nowrap"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
