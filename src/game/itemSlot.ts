import type { CarState } from '../sim/car.ts';
import { ITEMS } from '../sim/items.ts';
import { pop } from './hud.ts';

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
