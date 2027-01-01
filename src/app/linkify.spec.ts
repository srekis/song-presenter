import {linkify} from './linkify';

describe('linkify', () => {
    it('turns a bare address into a link', () => {
        expect(linkify('https://www.youtube.com/watch?v=aB3dE5gH9kL')).toEqual([
            {
                text: 'https://www.youtube.com/watch?v=aB3dE5gH9kL',
                href: 'https://www.youtube.com/watch?v=aB3dE5gH9kL',
            },
        ]);
    });

    it('keeps surrounding text and finds several addresses', () => {
        expect(linkify('Originál: http://a.example/x a https://youtu.be/Qw7 konec')).toEqual([
            {text: 'Originál: '},
            {text: 'http://a.example/x', href: 'http://a.example/x'},
            {text: ' a '},
            {text: 'https://youtu.be/Qw7', href: 'https://youtu.be/Qw7'},
            {text: ' konec'},
        ]);
    });

    it('leaves trailing punctuation outside the link', () => {
        expect(linkify('viz (https://b.example/p).')).toEqual([
            {text: 'viz ('},
            {text: 'https://b.example/p', href: 'https://b.example/p'},
            {text: ').'},
        ]);
    });

    it('returns plain text unchanged and ignores other schemes', () => {
        expect(linkify('jen text')).toEqual([{text: 'jen text'}]);
        expect(linkify('javascript:alert(1)')).toEqual([{text: 'javascript:alert(1)'}]);
        expect(linkify('')).toEqual([{text: ''}]);
    });
});
