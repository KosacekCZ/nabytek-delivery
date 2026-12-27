import { describe, expect, it } from 'vitest';
import { chord, melody, TUNES, type Section } from '../src/game/score.ts';
import { MAPS } from '../src/sim/maps.ts';

describe.each(Object.entries(TUNES))('%s', (_, tune) => {
  const sections: Section[] = tune.sections;

  it('has patterns of one bar and melodies as long as their chords', () => {
    for (const s of sections) {
      const chords = s.chords.split(' ');
      expect(chords.length % 4).toBe(0);
      for (const p of [s.bass, s.kick, s.snare, s.hat, s.comp?.pattern]) if (p) expect(p).toHaveLength(16);
      if (s.melody) expect(s.melody.notes.split('|')).toHaveLength(chords.length);
      chords.forEach(chord);
    }
  });

  it('puts chord notes under the long notes of the melody', () => {
    for (const s of sections) {
      if (!s.melody) continue;
      const chords = s.chords.split(' ').map(chord), long = melody(s.melody.notes).filter((n) => n.length >= 4 && n.at % 8 === 0);
      const off = long.filter((n) => !chords[Math.floor(n.at / 16)].includes(n.midi % 12));
      expect(off.length / Math.max(1, long.length), off.map((n) => `bar ${Math.floor(n.at / 16) + 1}: ${n.midi}`).join()).toBeLessThan(0.3);
    }
  });
});

it('has a tune for every map', () => {
  for (const m of MAPS) expect(TUNES).toHaveProperty(m.id);
});
