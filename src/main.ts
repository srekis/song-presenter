import {bootstrapApplication} from '@angular/platform-browser';
import {App} from './app/app/app';
import {appConfig} from './app/app.config';
import {language} from './app/i18n/i18n';

// Screen readers and browsers should know the UI language from the first render.
document.documentElement.lang = language();

bootstrapApplication(App, appConfig).catch((err: unknown) => {
    // biome-ignore lint/suspicious/noConsole: a failed bootstrap has no UI left to show the error
    console.error(err);
});
