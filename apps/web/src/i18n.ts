import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import bn from '@/locales/bn.json'
import en from '@/locales/en.json'

export const LANGUAGES = ['en', 'bn'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'lang'

// localStorage can throw (private mode, blocked storage); fall back to English.
function storedLanguage(): Language {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return LANGUAGES.includes(value as Language) ? (value as Language) : 'en'
  } catch {
    return 'en'
  }
}

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
  try {
    localStorage.setItem(STORAGE_KEY, lng)
  } catch {
    // Not persisting the choice is fine; it just resets on reload.
  }
})

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, bn: { translation: bn } },
  lng: storedLanguage(),
  fallbackLng: 'en',
  // React already escapes rendered values.
  interpolation: { escapeValue: false },
})

export default i18n
