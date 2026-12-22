import type {Language} from './i18n/i18n';

/**
 * Full user documentation, bundled as lazy text chunks from docs/ at build time.
 * Inlining avoids runtime asset URLs (and SPA 404 fallbacks returning index.html).
 */
export async function loadHelpDoc(language: Language): Promise<string> {
    return language === 'cs'
        ? (await import('../../../../docs/app-documentation.html')).default
        : (await import('../../../../docs/app-documentation.en.html')).default;
}
