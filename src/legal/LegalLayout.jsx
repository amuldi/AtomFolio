// Shared shell for the standalone legal pages (TermsOfService/PrivacyPolicy) — rendered by
// main.jsx based on window.location.pathname, not through a router.
import { useEffect, useState } from 'react';
import { detectPreferredLanguage, readStoredOption } from '../utils/storage.js';
import './legal.css';

const LANGUAGE_STORAGE_KEY = 'atom-sketch-language';

export function useLegalLanguage() {
  const [language, setLanguage] = useState(() =>
    readStoredOption(LANGUAGE_STORAGE_KEY, ['ko', 'en'], detectPreferredLanguage()),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // ignore blocked storage
    }
    document.documentElement.lang = language === 'en' ? 'en' : 'ko';
  }, [language]);

  return [language, setLanguage];
}

export function LegalLayout({ title, updated, language = 'ko', onLanguageChange, children }) {
  const en = language === 'en';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `${title} — AtomFolio`;
    }
  }, [title]);

  return (
    <div className="legal-page">
      <div className="legal-page__inner">
        <header className="legal-page__header">
          <div className="legal-page__nav">
            <a className="legal-page__back" href="/">
              <span className="legal-page__back-arrow" aria-hidden="true">
                ←
              </span>
              {en ? 'Back to AtomFolio' : 'AtomFolio로 돌아가기'}
            </a>
            {onLanguageChange ? (
              <div className="legal-page__lang" role="group" aria-label={en ? 'Language' : '언어'}>
                <button
                  type="button"
                  className={language === 'ko' ? 'is-active' : undefined}
                  aria-pressed={language === 'ko'}
                  onClick={() => onLanguageChange('ko')}
                >
                  한국어
                </button>
                <button
                  type="button"
                  className={language === 'en' ? 'is-active' : undefined}
                  aria-pressed={language === 'en'}
                  onClick={() => onLanguageChange('en')}
                >
                  English
                </button>
              </div>
            ) : null}
          </div>
          <h1 className="legal-page__title">{title}</h1>
          <p className="legal-page__updated">
            {en ? `Effective ${updated}` : `시행일 ${updated}`}
          </p>
        </header>

        <div className="legal-page__card">
          <div className="legal-page__body">{children}</div>
        </div>
      </div>
    </div>
  );
}
