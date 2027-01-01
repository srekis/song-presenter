import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import type {Segment, Song} from '@song-presenter/core';
import {linkify} from '../linkify';

const LinkDirectives = new Set(['link', 'url', 'youtube']);

/** Renders a parsed song with each chord stacked above the text segment it belongs to. */
@Component({
    selector: 'app-song-lines',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'[class.uppercase]': 'uppercase()'},
    templateUrl: './song-lines.html',
    styleUrl: './song-lines.css',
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
