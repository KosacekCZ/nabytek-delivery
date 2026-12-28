import type { CarState } from '../sim/car.ts';
import { isRare, ITEMS } from '../sim/items.ts';
import { el, pop } from './hud.ts';

/** Shows the item on board, in both modes: beside the speed, and on the button of a touch screen. */
export class ItemSlot {
  private shown = -2;
  private box = document.getElementById('item')!;
  private pad = document.querySelector<HTMLElement>('[data-pad=use]')!;

  /** `icons` holds one picture URL for each of ITEMS. */
  constructor(private icons: string[]) {}

  update({ item }: CarState) {
    if (item === this.shown) return;
    this.shown = item;
    for (const el of [this.box, this.pad]) {
      el.classList.toggle('none', item < 0);
      const img = el.querySelector('img')!;
      if (item >= 0) img.src = this.icons[item];
      else img.removeAttribute('src');
    }
    this.box.querySelector('span')!.textContent = item < 0 ? 'No item' : ITEMS[item].name;
    if (item >= 0) pop(this.box);
  }
}

/** The three items a player holds in Mayhem, with the keys that use them, and buttons for them on a touch screen. */
export class Pockets {
  private shown: number[] = [];
  private boxes: HTMLElement[] = [];
  private pads: HTMLElement[] = [];

  constructor(private icons: string[], count: number) {
    for (let i = 1; i <= count; i++) {
      const box = el('li'), pad = el('button');
      pad.dataset.pad = `slot${i}`;
      this.boxes.push(box);
      this.pads.push(pad);
    }
    const out = el('button', '', 'In / out');
    out.dataset.pad = 'enter';
    const hands = el('button', '', 'Hands');
    hands.dataset.pad = 'use';
    const fist = el('button', '', 'Punch');
    fist.dataset.pad = 'punch';
    const bounty = el('button', '', 'Bounty');
    bounty.dataset.pad = 'bounty';
    document.getElementById('pockets')!.replaceChildren(...this.boxes);
    document.getElementById('padpockets')!.replaceChildren(...this.pads, fist, hands, out, bounty);
  }

  update(slots: number[]) {
    slots.forEach((item, i) => {
      if (item === this.shown[i]) return;
      this.shown[i] = item;
      const picture = () => {
        const img = document.createElement('img');
        img.src = this.icons[item];
        img.alt = ITEMS[item].name;
        return img;
      };
      const box = this.boxes[i], pad = this.pads[i], full = item >= 0;
      box.className = [full && 'full', full && isRare(item) && 'rare'].filter(Boolean).join(' ');
      box.replaceChildren(el('kbd', '', String(i + 1)), ...(full ? [picture(), el('span', '', ITEMS[item].name)] : []));
      pad.classList.toggle('full', full);
      pad.setAttribute('aria-label', full ? `Use ${ITEMS[item].name}` : 'Empty slot');
      pad.replaceChildren(...(full ? [picture()] : []));
      if (full) pop(box);
    });
  }
}
