import {bootstrapApplication} from '@angular/platform-browser';
import {App} from './app/app';
import {appConfig} from './app/app.config';

bootstrapApplication(App, appConfig).catch((err: unknown) => {
    // biome-ignore lint/suspicious/noConsole: a failed bootstrap has no UI left to show the error
    console.error(err);
});
