import { BOUNTY, canStake, priceOn } from '../sim/bounty.ts';
import { earned, type ExpressWorld } from '../sim/express.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { $, el, formatMoney, hex } from './hud.ts';
import type { LocalInput } from './input.ts';

/** Where a player picks a rival to put money on, in Mayhem. While it is open, 1 2 3 pick one instead of using an item. */
export class BountyPanel {
  private box = $('bounty');
  private built = '';

  constructor(private input: LocalInput) {}

  update(world: ExpressWorld, me: number) {
    const { input, box } = this, game = world as ExpressWorld & { mayhem: Mayhem }, rivals = world.drivers.map((_, i) => i).filter((i) => i !== me), open = !!world.mayhem && !world.over && input.marking;
    input.rivals = world.mayhem ? rivals : [];
    if (!open) input.marking = false;
    const rich = !!world.mayhem && earned(world.couriers[me]) >= BOUNTY.stake;
    const key = !world.mayhem ? '' : open ? rivals.map((i) => `${i}:${priceOn(game, i)}${canStake(game, me, i)}`).join() : String(rich);
    if (key === this.built) return;
    this.built = key;
    box.hidden = !open && !rich;
    box.className = open ? 'open' : '';
    if (!open) {
      const line = el('p', '', 'Put a bounty on someone');
      line.prepend(el('kbd', '', 'B'));
      box.replaceChildren(line);
      return;
    }
    const list = el('ol');
    list.append(...rivals.map((i, n) => {
      const li = el('li', canStake(game, me, i) ? '' : 'off'), price = priceOn(game, i);
      li.style.setProperty('--car', hex(world.drivers[i].color));
      li.append(el('kbd', '', String(n + 1)), el('span', '', world.drivers[i].name), el('b', '', price ? formatMoney(price) : ''));
      li.onpointerdown = (e) => { e.preventDefault(); input.pick(n + 1); };
      return li;
    }));
    box.replaceChildren(el('p', '', rich ? `Put ${formatMoney(BOUNTY.stake)} on…` : `You need ${formatMoney(BOUNTY.stake)}`), list, el('small', '', 'Whoever destroys their vehicle gets it all. If nobody does, they keep it.'));
  }
}
