import {ChangeDetectionStrategy, Component, DestroyRef, effect, inject, output, signal} from '@angular/core';
import {DomSanitizer, type SafeResourceUrl} from '@angular/platform-browser';
import {loadHelpDoc} from '../help-docs';
import {language, setLanguage, t} from '../i18n/i18n';

/**
 * Full bilingual user documentation inside an in-app frame, following the active UI language.
 * The documentation is loaded as a bundled string and shown via a Blob URL so its own styles
 * and TOC script work without depending on static asset paths.
 */
@Component({
    selector: 'app-help-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './help-dialog.html',
    styleUrl: './help-dialog.css',
    host: {
        '(document:keydown.escape)': 'closed.emit()',
        '(window:message)': 'onMessage($event)',
    },
})
export class HelpDialog {
    protected readonly t = t;
    public readonly closed = output<void>();
    protected readonly docsUrl = signal<SafeResourceUrl | null>(null);
    private readonly sanitizer = inject(DomSanitizer);
    private objectUrl: string | null = null;

    public constructor() {
        effect((onCleanup) => {
            const lang = language();
            let alive = true;
            onCleanup(() => {
                alive = false;
            });
            loadHelpDoc(lang).then(
                (html) => {
                    if (!alive) {
                        return;
                    }
                    const url = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
                    if (this.objectUrl) {
                        URL.revokeObjectURL(this.objectUrl);
                    }
                    this.objectUrl = url;
                    this.docsUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
                },
                () => {
                    // Keep the loading state if the lazy documentation chunk cannot be fetched.
                },
            );
        });
        inject(DestroyRef).onDestroy(() => {
            if (this.objectUrl) {
                URL.revokeObjectURL(this.objectUrl);
            }
        });
    }

    protected onMessage(event: MessageEvent): void {
        if (event.origin !== location.origin) {
            return;
        }
        if (event.data === 'close-help') {
            this.closed.emit();
        } else if (event.data === 'help-language:cs' || event.data === 'help-language:en') {
            setLanguage(event.data.endsWith(':en') ? 'en' : 'cs');
        }
    }
}
