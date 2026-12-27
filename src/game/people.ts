/** The playable drivers. Change `name` here; `look` picks the model in render/character.ts. */
export interface Person { id: string; name: string; look: string }

export const PEOPLE: Person[] = [
  { id: 'p1', name: 'Honza', look: 'fringe' },
  { id: 'p2', name: 'Tessi', look: 'swept' },
  { id: 'p3', name: 'Dan', look: 'tousled' },
  { id: 'p4', name: 'Tonda', look: 'moustache' },
  { id: 'p5', name: 'Sam', look: 'quiff' },
  { id: 'p6', name: 'Mik', look: 'beard' },
];
