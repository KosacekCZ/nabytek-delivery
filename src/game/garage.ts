import type { View } from '../render/view.ts';
import type { Sound } from './audio.ts';
import { COSMETICS, CRATE_PRICE, KINDS, RARITIES, type Cosmetic, type Kind } from './cosmetics.ts';
import { $, el, formatMoney, hex } from './hud.ts';
import type { Locker, Opening } from './locker.ts';

const KIND_NAMES: Record<Kind, string> = { car: 'Special vehicle', paint: 'Colour', rim: 'Rims', flame: 'Nitro flame', trail: 'Trail' };

/** The window where crates are opened and their contents put on. */
export class Garage {
  private dialog = $<HTMLDialogElement>('garage');
  /** Drawn when first needed, as it takes a moment. */
  private icons?: ReturnType<View['cosmeticIcons']>;
  private opening: Opening | null = null;

  /** `onChange` runs when the balance or the gear may be different. */
  constructor(private locker: Locker, private view: View, private sound: Sound, private onChange: () => void) {
    this.dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (this.playing && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); this.view.skipCrate(); }
    });
    this.dialog.addEventListener('close', () => this.stop());
    this.dialog.addEventListener('click', (e) => {
      // The click that bought the crate ends here too, on a button that is gone.
      if (!(e.target as Node).isConnected) return;
      if (this.playing) this.view.skipCrate();
      else if (e.target === this.dialog && !this.opening) this.close();
    });
  }

  /** The crate has not shown its contents yet. */
  private get playing() { return !!this.opening && !this.dialog.querySelector('.found'); }

  open() {
    this.icons ??= this.view.cosmeticIcons();
    this.locker.sync();
    this.fill();
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.scrollTop = 0;
  }

  close() { if (this.dialog.open) this.dialog.close(); }

  private stop() {
    this.opening = null;
    this.view.closeCrate();
    this.dialog.classList.remove('opening');
    document.body.classList.remove('unboxing');
  }

  private fill() {
    const { locker } = this, top = el('header'), crate = el('section', 'crate'), about = el('div'), picture = document.createElement('img');
    top.append(el('h2', '', 'Garage'), el('b', 'balance', formatMoney(locker.balance)), button('Close', () => this.close()));
    picture.src = this.icons!.crate;
    picture.alt = 'Cardboard box with the Nábytek logo';
    const odds = el('ul', 'odds');
    odds.append(...Object.entries(RARITIES).map(([id, r]) => {
      const li = el('li', '', `${r.name} ${r.chance} %`), kinds = Object.values(KINDS).filter((k) => k.rarity === id).map((k) => k.title.toLowerCase());
      li.style.setProperty('--tone', hex(r.color));
      li.append(el('small', '', kinds.join(', ')));
      return li;
    }));
    about.append(el('h3', '', 'Cardboard crate'), el('p', '', 'One surprise for your vehicle. If you have it already, you get part of the price back.'), odds, this.buyButton());
    crate.append(picture, about);
    this.dialog.replaceChildren(top, crate, ...(Object.keys(KINDS) as Kind[]).map((kind) => this.shelf(kind)));
  }

  private buyButton(label = 'Open a crate') {
    const missing = CRATE_PRICE - this.locker.balance;
    const buy = button(missing > 0 ? `${formatMoney(missing)} to go` : `${label} (${formatMoney(CRATE_PRICE)})`, () => this.buy(), 'buy');
    buy.disabled = missing > 0;
    return buy;
  }

  private shelf(kind: Kind) {
    const items = COSMETICS.filter((c) => c.kind === kind), owned = items.filter((c) => this.locker.owns(c.id)).length;
    const section = el('section', `shelf ${kind}`), title = el('h3', '', KINDS[kind].title), grid = el('div', 'tiles');
    title.append(el('small', '', `${owned} of ${items.length}`));
    grid.append(...items.map((c) => {
      const has = this.locker.owns(c.id), on = this.locker.data.gear[kind] === c.id;
      const tile = button('', () => {
        this.locker.wear(kind, on ? null : c.id);
        this.onChange();
        this.fill();
        this.dialog.querySelector<HTMLElement>(`[data-id=${c.id}]`)?.focus({ preventScroll: true });
      }, 'tile');
      tile.dataset.id = c.id;
      tile.disabled = !has;
      tile.setAttribute('aria-pressed', String(on));
      tile.style.setProperty('--tone', hex(RARITIES[c.rarity].color));
      tile.append(this.picture(c), el('span', '', c.name), el('small', '', on ? 'On' : has ? 'Put on' : 'Not found yet'));
      return tile;
    }));
    section.append(title, grid);
    return section;
  }

  private picture(c: Cosmetic) {
    const url = this.icons!.items.get(c.id);
    if (url) return Object.assign(document.createElement('img'), { src: url, alt: '' });
    const swatch = el('i', c.kind);
    swatch.style.setProperty('--glow', c.value === null ? 'transparent' : hex(c.value));
    if (c.value === null) swatch.classList.add('rainbow');
    return swatch;
  }

  /** Pay, then play the opening. The crate is saved before the first frame of it. */
  private buy() {
    const opening = this.locker.open();
    if (!opening) return this.fill();
    this.opening = opening;
    this.onChange();
    this.dialog.classList.add('opening');
    document.body.classList.add('unboxing');
    this.dialog.replaceChildren(el('p', 'skip', 'Click to skip'));
    this.dialog.focus();
    this.view.openCrate(opening.item, {
      onCue: (cue) => {
        if (cue === 'land') this.sound.hit(14);
        else if (cue === 'shake') this.sound.drop();
        else if (cue === 'open') this.sound.unbox(opening.item.rarity === 'super');
        else this.show(opening);
      },
    });
  }

  private show({ item, refund }: Opening) {
    const rarity = RARITIES[item.rarity], card = el('div', 'found'), row = el('div', 'pair');
    card.setAttribute('role', 'status');
    card.style.setProperty('--tone', hex(rarity.color));
    card.append(el('small', '', rarity.name), el('h2', '', item.name), el('p', '', refund ? `${KIND_NAMES[item.kind]} you already had. ${formatMoney(refund)} back.` : KIND_NAMES[item.kind]));
    if (!refund) row.append(button('Put on', () => {
      this.locker.wear(item.kind, item.id);
      this.onChange();
      this.back();
    }, 'main'));
    row.append(this.buyButton('Open another'), button('Back to garage', () => this.back()));
    card.append(row);
    this.dialog.replaceChildren(card);
    row.querySelector<HTMLElement>('button:not(:disabled)')!.focus();
  }

  private back() {
    this.stop();
    this.fill();
    this.dialog.scrollTop = 0;
  }
}

function button(label: string, onclick: () => void, className = '') {
  return Object.assign(document.createElement('button'), { type: 'button' as const, textContent: label, className, onclick });
}
