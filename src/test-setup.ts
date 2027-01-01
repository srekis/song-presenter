import {setLanguage} from './app/i18n/i18n';

// The specs assert Czech texts; the language of the machine running them must not matter.
setLanguage('cs');

// jsdom has no object URL API; the in-app help frame uses it to render the bundled documentation.
if (!URL.createObjectURL) {
    let next = 0;
    URL.createObjectURL = () => `blob:help-doc-${++next}`;
    URL.revokeObjectURL = () => {
        // Nothing to release: object URLs are plain strings in jsdom.
    };
}
