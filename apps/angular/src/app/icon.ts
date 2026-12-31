import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';

/** 24×24 stroke paths (Lucide-style, ISC licence), joined by `|` when an icon has several shapes. */
const Paths = {
    fit: 'M8 3H5a2 2 0 0 0-2 2v3|M21 8V5a2 2 0 0 0-2-2h-3|M3 16v3a2 2 0 0 0 2 2h3|M16 21h3a2 2 0 0 0 2-2v-3',
    uppercase: 'M4 20 10 4l6 16|M5.9 15h8.2|M18 12h3|M19.5 12v8',
    reset: 'M3 12a9 9 0 1 0 3-6.7L3 8|M3 3v5h5',
    apply: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z|M17 21v-8H7v8|M7 3v5h8',
    fullscreen: 'M15 3h6v6|M9 21H3v-6|M21 3l-7 7|M3 21l7-7',
    awake: 'M12 2v2|M12 20v2|M4.9 4.9l1.4 1.4|M17.7 17.7l1.4 1.4|M2 12h2|M20 12h2|M4.9 19.1l1.4-1.4|M17.7 6.3l1.4-1.4|M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8|M3 3v5h5|M12 7v5l4 2',
    edit: 'M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
    export: 'M12 3v12|M7 10l5 5 5-5|M4 21h16',
    print: 'M6 9V2h12v7|M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2|M6 14h12v8H6z',
    pdf: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6|M5.8 19v-5h1.4a1.4 1.4 0 0 1 0 2.8H5.8|M10.4 14v5h.8a2.5 2.5 0 0 0 0-5z|M17.6 14h-2.4v5|M15.2 16.4h1.8',
    trash: 'M3 6h18|M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6|M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2|M10 11v6|M14 11v6',
    hide: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z|M3 3l18 18',
    playlistEdit: 'M8 6h13|M8 12h13|M8 18h8|M3 6h.01|M3 12h.01|M3 18h.01|M19 15v6|M16 18h6',
    link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7|M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
    remove: 'M5 12h14',
    openLink: 'M15 3h6v6|M10 14 21 3|M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
    plus: 'M12 5v14|M5 12h14',
    chevronDown: 'M6 9l6 6 6-6',
    tools: 'M4 21v-7|M4 10V3|M12 21v-9|M12 8V3|M20 21v-5|M20 12V3|M1 14h6|M9 8h6|M17 16h6',
    sun: 'M12 2v2|M12 20v2|M4.9 4.9l1.4 1.4|M17.7 17.7l1.4 1.4|M2 12h2|M20 12h2|M4.9 19.1l1.4-1.4|M17.7 6.3l1.4-1.4|M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
    moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
    help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z|M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4|M12 17.5h.01',
} as const;

export type IconName = keyof typeof Paths;

/** Decorative inline icon; the surrounding button carries the accessible name. */
@Component({
    selector: 'app-icon',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    @for (d of paths(); track d) {
      <path [attr.d]="d" />
    }
  </svg>`,
    styles: ':host { display: inline-flex; vertical-align: middle; }',
})
export class Icon {
    public readonly name = input.required<IconName>();
    protected readonly paths = computed(() => Paths[this.name()].split('|'));
}
