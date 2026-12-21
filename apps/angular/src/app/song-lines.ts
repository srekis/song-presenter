import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import type {Segment, Song} from '@song-presenter/core';
import {linkify} from './linkify';

const LinkDirectives = new Set(['link', 'url', 'youtube']);

/** Renders a parsed song with each chord stacked above the text segment it belongs to. */
@Component({
    selector: 'app-song-lines',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'[class.uppercase]': 'uppercase()'},
    template: `
    @for (section of sections(); track $index) {
      <section class="block">
        @if (section.heading !== null) {
          <h3 class="section">{{ section.heading }}</h3>
        }
        @for (line of section.lines; track $index) {
          <div class="line">
            @for (segment of line; track $index) {
              <span class="segment">
                <span class="chord">{{ segment.chord }}</span>
                <span class="text">@for (part of parts(segment.text); track $index) {@if (part.href) {<a [href]="part.href" target="_blank" rel="noopener noreferrer">{{ part.text }}</a>} @else {{{ part.text }}}}</span>
              </span>
            } @empty {
              <span class="segment">
                <span class="chord"></span><span class="text">&nbsp;</span>
              </span>
            }
          </div>
        }
      </section>
    }
  `,
    styles: `
    :host {
      display: block;
      line-height: 1.25;
    }
    .block {
      break-inside: avoid;
    }
    .line {
      margin-bottom: 0.35em;
    }
    .section {
      margin: 1em 0 0.3em;
      font-size: 0.8em;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .segment {
      display: inline-flex;
      flex-direction: column;
      vertical-align: bottom;
    }
    .chord {
      min-height: 1.25em;
      padding-right: 0.4em;
      font-weight: 700;
      font-size: 0.85em;
      color: var(--chord-color);
    }
    .text {
      white-space: pre-wrap;
    }
    .text a {
      color: var(--accent);
      text-decoration: underline;
      text-transform: none;
      overflow-wrap: anywhere;
    }
    :host(.uppercase) .text {
      text-transform: uppercase;
    }
  `,
})
export class SongLines {
    public readonly song = input.required<Song>();
    /** Display lyrics in capitals (chords, headings and the source stay untouched). */
    public readonly uppercase = input(false);

    /** A heading plus the lyrics lines up to the next heading; kept together when laid out in columns. */
    protected readonly parts = linkify;

    protected readonly sections = computed(() => {
        const sections: Array<{heading: string | null; lines: Array<Array<Segment>>}> = [];
        for (const line of this.song().lines) {
            if (line.kind === 'comment') {
                sections.push({heading: line.text, lines: []});
            } else if (line.kind === 'lyrics') {
                if (!sections.length) {
                    sections.push({heading: null, lines: []});
                }
                sections[sections.length - 1]?.lines.push(line.segments);
            } else if (LinkDirectives.has(line.name) && line.value) {
                // `{link: https://…}` is shown as a clickable line.
                if (!sections.length) {
                    sections.push({heading: null, lines: []});
                }
                sections[sections.length - 1]?.lines.push([{chord: '', text: line.value}]);
            }
        }
        return sections;
    });
}
