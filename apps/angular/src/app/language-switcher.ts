/** Language selector; every language is named in itself so it is found whatever the active one is. */
import {ChangeDetectionStrategy, Component} from '@angular/core';
import {isLanguage, Languages, language, setLanguage, t} from './i18n/i18n';

@Component({
    selector: 'app-language-switcher',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <select [attr.aria-label]="t('languageLabel')" [value]="language()" (change)="change($event)">
            @for (option of languages; track option.code) {
                <option [value]="option.code" [selected]="option.code === language()">{{ option.label }}</option>
            }
        </select>
    `,
    styles: `
        select {
            width: 100%;
        }
    `,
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
