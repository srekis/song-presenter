/** Language selector; every language is named in itself so it is found whatever the active one is. */
import {ChangeDetectionStrategy, Component} from '@angular/core';
import {isLanguage, Languages, language, setLanguage, t} from '../i18n/i18n';

@Component({
    selector: 'app-language-switcher',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './language-switcher.html',
})
export class LanguageSwitcher {
    protected readonly t = t;
    protected readonly language = language;
    protected readonly languages = Languages;

    protected change(event: Event): void {
        const value = (event.target as HTMLSelectElement).value;
        if (isLanguage(value)) {
            setLanguage(value);
        }
    }
}
