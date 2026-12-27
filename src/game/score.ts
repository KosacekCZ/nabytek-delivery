/**
 * The soundtrack, written as text. Everything counts in sixteenths, 16 to a bar.
 * Melody: `note:length`, `-` for a rest, bars split by `|`. Patterns: one character per sixteenth.
 * Bass patterns use chord degrees (1, 3, 5, 8 = octave), and `_` holds the note before it.
 */
export type Voice = 'accordion' | 'brass' | 'lead' | 'pluck' | 'vibes' | 'organ' | 'pad' | 'arp';
export type BassVoice = 'tuba' | 'saw' | 'round';

export interface Section {
  chords: string;
  melody?: { voice: Voice; notes: string; /** Add a second voice on the chord note below. */ harmony?: boolean };
  comp?: { voice: Voice; pattern: string };
  /** Sustained chords underneath. */
  pad?: boolean;
  bass: string;
  /** `x` is a hit and `X` an accent; `o` on the hat is open. */
  kick?: string; snare?: string; hat?: string;
  /** Snare roll into the next section. */
  fill?: boolean;
}
export interface Tune { title: string; bpm: number; bass: BassVoice; sections: Section[] }

const FOUR = 'X...X...X...X...', BACK = '....X.......X...', OFF = '..o...o...o...o.', EIGHTS = 'x.x.x.x.x.x.x.x.', DRIVE = 'x.xxx.xxx.xxx.xx';

const POLKA_1 = 'D5:2 B4:1 D5:1 G5:4 F#5:2 G5:2 B5:4 | A5:2 G5:2 D5:4 B4:4 -:4 | C5:2 D5:1 E5:1 F#5:4 E5:2 F#5:2 A5:4 | G5:2 F#5:2 C5:4 A4:4 -:4 | ';
const BRNO_HOOK = 'A5:3 G5:3 A5:2 C6:4 A5:4 | B5:3 A5:3 G5:2 D5:4 G5:4 | G5:3 E5:3 G5:2 B5:4 G5:4 | A5:6 E5:2 C5:4 E5:4 | F5:3 G5:3 A5:2 C6:6 A5:2 | B5:3 C6:3 D6:2 B5:4 G5:4 | C6:3 B5:3 G5:2 E5:4 G5:4 | G#5:4 B5:4 E6:4 D6:4';
const NIGHT = 'D5:6 F5:6 E5:4 | D5:4 A4:12 | Bb4:6 D5:6 F5:4 | E5:4 C5:12 | D5:6 F5:6 A5:4 | G5:4 F5:4 D5:8 | Bb5:6 A5:6 G5:4 | A5:8 C#5:4 E5:4';
const SKA = 'E5:2 -:2 A5:2 -:2 C#6:4 B5:2 A5:2 | F#5:2 A5:2 C#6:2 A5:2 F#5:4 -:4 | D5:2 F#5:2 A5:2 F#5:2 D6:4 C#6:2 B5:2 | B5:2 G#5:2 E5:4 -:2 E5:2 F#5:2 G#5:2 | A5:2 -:2 A5:2 -:2 C#6:4 E6:4 | C#6:2 A5:2 F#5:4 F#5:2 G#5:2 A5:4 | B5:2 A5:2 F#5:2 D5:2 B4:2 D5:2 F#5:4 | E5:2 G#5:2 B5:2 D6:2 C#6:2 B5:2 G#5:4';

export const TUNES = {
  /** Options screen: lounge bossa for a quiet furniture showroom. */
  menu: {
    title: 'Showroom', bpm: 104, bass: 'round',
    sections: [
      {
        chords: 'Fmaj7 Dm7 Gm7 C7 Fmaj7 Am7 Bbmaj7 C7',
        melody: { voice: 'vibes', notes: 'A5:3 G5:3 E5:6 C5:4 | F5:3 E5:3 D5:6 A4:4 | Bb4:3 D5:3 F5:4 A5:6 | G5:6 E5:2 C5:8 | A5:3 C6:3 A5:2 E5:8 | G5:3 E5:3 C5:2 E5:8 | D5:3 F5:3 A5:2 D6:4 C6:4 | Bb5:6 G5:2 E5:4 -:4' },
        comp: { voice: 'organ', pattern: 'x..x..x...x..x..' }, bass: '1_____5_5_____1_', kick: 'x.....x.x.....x.', snare: '...x..x....x..x.', hat: 'x.xxx.xxx.xxx.xx',
      },
      {
        chords: 'Bbmaj7 C7 Am7 Dm7 Gm7 C7 Fmaj7 C7',
        melody: { voice: 'vibes', notes: 'D5:4 F5:4 A5:8 | G5:3 E5:3 C5:10 | C5:4 E5:4 G5:8 | F5:3 D5:3 A4:10 | Bb4:4 D5:4 F5:6 G5:2 | E5:4 G5:4 Bb5:8 | A5:6 G5:2 E5:4 C5:4 | -:16' },
        comp: { voice: 'organ', pattern: 'x..x..x...x..x..' }, pad: true, bass: '1_____5_5_____1_', kick: 'x.....x.x.....x.', snare: '...x..x....x..x.', hat: 'x.xxx.xxx.xxx.xx',
      },
    ],
  },

  /** Praha: a brass-band polka that wandered into a rave. */
  praha: {
    title: 'Dovážka po Praze', bpm: 148, bass: 'tuba',
    sections: [
      {
        chords: 'G G D7 D7 D7 D7 G G',
        melody: { voice: 'accordion', notes: POLKA_1 + 'A4:2 C5:2 F#5:2 E5:2 D5:2 C5:2 A4:2 F#4:2 | A4:3 B4:1 C5:4 D5:4 F#5:4 | G5:3 D5:1 B4:4 D5:2 E5:2 F#5:2 D5:2 | G5:4 D5:2 B4:2 G4:4 -:4' },
        comp: { voice: 'accordion', pattern: '..x...x...x...x.' }, bass: '1...5...1...5...', kick: FOUR, snare: '..x...x...x...x.', hat: EIGHTS,
      },
      {
        chords: 'G G D7 D7 C G D7 G',
        melody: { voice: 'accordion', harmony: true, notes: POLKA_1 + 'E5:2 G5:2 C6:4 B5:2 A5:2 G5:4 | D5:2 G5:2 B5:4 A5:2 G5:2 D5:4 | F#5:2 A5:2 C6:2 A5:2 F#5:2 E5:2 D5:2 C5:2 | B4:2 D5:2 G5:4 G5:2 -:2 G5:2 -:2' },
        comp: { voice: 'accordion', pattern: '..x...x...x...x.' }, bass: '1...5...1...5...', kick: FOUR, snare: BACK, hat: OFF, fill: true,
      },
      {
        chords: 'C C G7 G7 F C D7 D7',
        melody: { voice: 'brass', harmony: true, notes: 'E5:6 G5:2 E5:4 C5:4 | G4:4 C5:4 E5:8 | D5:6 F5:2 D5:4 B4:4 | G4:4 B4:4 D5:8 | C5:4 F5:4 A5:6 G5:2 | E5:4 G5:4 C6:4 G5:4 | A5:4 F#5:4 D5:4 C5:4 | D5:2 E5:2 F#5:2 G5:2 A5:2 B5:2 C6:2 D6:2' },
        comp: { voice: 'accordion', pattern: '..x...x...x...x.' }, bass: '1...5...1...5...', kick: 'X.......X.......', snare: BACK, hat: EIGHTS, fill: true,
      },
      {
        chords: 'Em C G D Em C D D7',
        melody: { voice: 'lead', notes: 'E5:2 E5:1 G5:1 B5:2 G5:2 E5:2 G5:2 F#5:2 E5:2 | E5:2 E5:1 G5:1 C6:2 G5:2 E5:2 G5:2 F#5:2 E5:2 | D5:2 D5:1 G5:1 B5:2 G5:2 D5:2 G5:2 A5:2 B5:2 | A5:4 F#5:4 D5:4 F#5:4 | E5:2 E5:1 G5:1 B5:2 G5:2 E5:2 G5:2 F#5:2 E5:2 | E5:2 E5:1 G5:1 C6:2 G5:2 E5:2 G5:2 F#5:2 E5:2 | F#5:2 F#5:1 A5:1 D6:2 A5:2 F#5:2 A5:2 B5:2 C6:2 | D6:4 C6:4 A5:4 F#5:4' },
        comp: { voice: 'accordion', pattern: '..x...x...x...x.' }, pad: true, bass: '..1...1...1...8.', kick: FOUR, snare: BACK, hat: OFF, fill: true,
      },
    ],
  },

  /** Brno: eurobeat for long, fast corners. */
  brno: {
    title: 'Brněnský drift', bpm: 156, bass: 'saw',
    sections: [
      {
        chords: 'Am Am F G Am Am F E',
        melody: { voice: 'pluck', notes: 'A4:2 C5:2 E5:2 A4:2 C5:2 E5:2 G5:2 E5:2 | A4:2 C5:2 E5:2 A4:2 D5:2 C5:2 B4:2 G4:2 | A4:2 C5:2 F5:2 A4:2 C5:2 F5:2 A5:2 F5:2 | B4:2 D5:2 G5:2 B4:2 D5:2 G5:2 B5:2 G5:2 | A4:2 C5:2 E5:2 A4:2 C5:2 E5:2 G5:2 E5:2 | A4:2 C5:2 E5:2 A4:2 D5:2 C5:2 B4:2 G4:2 | A4:2 C5:2 F5:2 A4:2 C5:2 F5:2 A5:2 F5:2 | B4:2 E5:2 G#5:2 B4:2 E5:2 G#5:2 B5:4' },
        bass: '..11..11..11..88', kick: FOUR, snare: BACK, hat: OFF, fill: true,
      },
      { chords: 'F G Em Am F G C E', melody: { voice: 'lead', notes: BRNO_HOOK }, comp: { voice: 'brass', pattern: 'x..x..x.........' }, pad: true, bass: '..11..11..11..88', kick: FOUR, snare: BACK, hat: OFF },
      {
        chords: 'Dm G C Am Dm F E E7',
        melody: { voice: 'brass', notes: 'F5:4 A5:4 D6:6 C6:2 | B5:4 G5:4 D5:8 | E5:4 G5:4 C6:6 B5:2 | A5:4 E5:4 C5:8 | D5:4 F5:4 A5:6 D6:2 | C6:4 A5:4 F5:8 | E5:4 G#5:4 B5:4 D6:4 | E6:8 B5:4 G#5:4' },
        pad: true, comp: { voice: 'arp', pattern: 'xxxxxxxxxxxxxxxx' }, bass: '1_______5_______', kick: 'X.......X.......', snare: '........X.......', hat: EIGHTS, fill: true,
      },
      { chords: 'F G Em Am F G C E', melody: { voice: 'lead', harmony: true, notes: BRNO_HOOK }, comp: { voice: 'brass', pattern: 'x..x..x...x..x..' }, pad: true, bass: '..11..11..11..88', kick: FOUR, snare: BACK, hat: DRIVE, fill: true },
    ],
  },

  /** Ostrava: machines and neon after dark. */
  ostrava: {
    title: 'Noční směna', bpm: 138, bass: 'saw',
    sections: [
      { chords: 'Dm Dm Bb C Dm Dm Gm A', comp: { voice: 'arp', pattern: 'x.xxx.xxx.xxx.xx' }, bass: '1.11.11.1.11.18.', kick: FOUR, hat: OFF, snare: BACK },
      { chords: 'Dm Dm Bb C Dm Dm Gm A', melody: { voice: 'lead', notes: NIGHT }, comp: { voice: 'arp', pattern: 'x.xxx.xxx.xxx.xx' }, pad: true, bass: '1.11.11.1.11.18.', kick: FOUR, snare: BACK, hat: DRIVE, fill: true },
      {
        chords: 'Bb C Dm Dm Bb C F A',
        melody: { voice: 'brass', harmony: true, notes: 'D5:3 D5:3 F5:2 Bb5:4 A5:4 | G5:3 G5:3 E5:2 C5:4 E5:4 | F5:3 E5:3 D5:2 A4:8 | -:4 D5:4 F5:4 A5:4 | Bb5:3 A5:3 F5:2 D5:4 F5:4 | G5:3 A5:3 G5:2 E5:4 C5:4 | A5:8 F5:4 C5:4 | A5:4 G5:4 E5:4 C#5:4' },
        pad: true, bass: '1..1..1.1..1..8.', kick: 'X..X..X.X..X..X.', snare: BACK, hat: EIGHTS, fill: true,
      },
      { chords: 'Dm Dm Bb C Dm Dm Gm A', melody: { voice: 'pluck', notes: NIGHT }, pad: true, bass: '1_______________', hat: '....x.......x...', kick: 'X...............', fill: true },
    ],
  },

  /** Express mode: ska with the clock running. */
  express: {
    title: 'Expres do domu', bpm: 170, bass: 'round',
    sections: [
      { chords: 'A F#m D E A F#m Bm E', melody: { voice: 'brass', notes: SKA }, comp: { voice: 'organ', pattern: '..x...x...x...x.' }, bass: '1...3...5...3...', kick: 'X.......X.......', snare: BACK, hat: EIGHTS },
      {
        chords: 'D E C#m F#m D E A A',
        melody: { voice: 'accordion', notes: 'F#5:6 A5:2 D6:8 | B5:6 G#5:2 E5:8 | G#5:6 B5:2 C#6:8 | A5:6 F#5:2 C#5:8 | F#5:4 A5:4 D6:4 F#6:4 | E6:4 D6:4 B5:4 G#5:4 | C#6:4 B5:4 A5:4 E5:4 | A5:2 A5:2 -:2 A5:2 -:8' },
        comp: { voice: 'organ', pattern: '..x...x...x...x.' }, pad: true, bass: '1...3...5...8...', kick: FOUR, snare: BACK, hat: OFF, fill: true,
      },
      { chords: 'A F#m D E A F#m Bm E', melody: { voice: 'brass', harmony: true, notes: SKA }, comp: { voice: 'organ', pattern: '..x...x...x...x.' }, bass: '1...3...5...3...', kick: FOUR, snare: BACK, hat: EIGHTS, fill: true },
      {
        chords: 'F#m D A E F#m D E E7',
        melody: { voice: 'lead', notes: 'F#5:2 F#5:2 A5:2 F#5:2 C#6:4 A5:4 | F#5:2 F#5:2 A5:2 F#5:2 D6:4 A5:4 | E5:2 E5:2 A5:2 E5:2 C#6:4 A5:4 | B5:4 G#5:4 E5:8 | F#5:2 F#5:2 A5:2 F#5:2 C#6:4 A5:4 | F#5:2 F#5:2 A5:2 F#5:2 D6:4 F#6:4 | E6:4 D6:4 B5:4 G#5:4 | E5:2 F#5:2 G#5:2 A5:2 B5:2 C#6:2 D6:2 E6:2' },
        comp: { voice: 'brass', pattern: 'x.......x.......' }, bass: '1.1.1.1.1.1.1.1.', kick: 'X.......X.X.....', snare: BACK, hat: EIGHTS, fill: true,
      },
    ],
  },

  /** Results. */
  results: {
    title: 'Vyprodáno!', bpm: 116, bass: 'round',
    sections: [
      {
        chords: 'C Am7 F G C Am7 Dm7 G7',
        melody: { voice: 'brass', harmony: true, notes: 'G5:3 E5:3 G5:2 C6:8 | B5:3 A5:3 E5:2 A5:8 | A5:3 F5:3 A5:2 C6:4 D6:4 | B5:8 G5:4 -:4 | E5:3 G5:3 C6:2 E6:8 | C6:3 A5:3 E5:2 C5:8 | D5:3 F5:3 A5:2 F5:4 D5:4 | G5:2 A5:2 B5:4 D6:4 -:4' },
        comp: { voice: 'organ', pattern: '..x..x....x..x..' }, bass: '1..1..8...5.3.5.', kick: 'X.....x.X.......', snare: BACK, hat: DRIVE,
      },
      { chords: 'F Em7 Dm7 C F Em7 Dm7 G7', melody: { voice: 'vibes', notes: 'A5:4 C6:4 A5:2 G5:2 F5:4 | G5:4 B5:4 G5:8 | F5:4 A5:4 F5:2 E5:2 D5:4 | E5:4 G5:4 C5:8 | A5:4 C6:4 A5:2 G5:2 F5:4 | G5:4 B5:4 E6:8 | D6:4 C6:4 A5:4 F5:4 | G5:4 B5:4 D6:4 -:4' }, comp: { voice: 'organ', pattern: '..x..x....x..x..' }, pad: true, bass: '1..1..8...5.3.5.', kick: 'X.....x.X.......', snare: BACK, hat: EIGHTS, fill: true },
    ],
  },
} satisfies Record<string, Tune>;
export type TuneId = keyof typeof TUNES;

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (letter: string, sign: string) => LETTERS[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);
const SHAPES: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11] };

/** Pitch classes 0 to 11, root first. */
export function chord(name: string): number[] {
  const [, letter, sign, kind] = /^([A-G])([#b]?)(.*)$/.exec(name)!;
  return SHAPES[kind].map((n) => (pitch(letter, sign) + n + 12) % 12);
}

export interface Note { at: number; length: number; midi: number }
/** Notes of a melody, with times in sixteenths from its start. */
export function melody(text: string): Note[] {
  const notes: Note[] = [];
  text.split('|').forEach((bar, i) => {
    let at = i * 16;
    for (const token of bar.trim().split(/\s+/)) {
      const [name, length] = token.split(':'), m = /^([A-G])([#b]?)(\d)$/.exec(name);
      if (m) notes.push({ at, length: +length, midi: pitch(m[1], m[2]) + (+m[3] + 1) * 12 });
      at += +length;
    }
    if (at !== (i + 1) * 16) throw new Error(`Bar ${i + 1} is ${at - i * 16} sixteenths long: ${bar}`);
  });
  return notes;
}
