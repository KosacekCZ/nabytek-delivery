import { CODE_LENGTH, tidyCode } from '../net/peer.ts';
import { MAX_PLAYERS } from '../net/protocol.ts';
import type { RoomState } from '../net/room.ts';
import { CAR_SPECS } from '../sim/config.ts';
import { worn } from './cosmetics.ts';
import { $, el, hex } from './hud.ts';

/** Links to a room look like this: …/?room=ABCDE */
const PARAM = 'room';

/** The part of the menu where friends get together. */
export class RoomPanel {
  private busy = false;

  constructor(on: { create(): void; join(code: string): void; leave(): void }) {
    const code = $<HTMLInputElement>('code');
    code.oninput = () => { code.value = tidyCode(code.value); };
    const join = () => {
      if (this.busy) return;
      if (code.value.length === CODE_LENGTH) on.join(code.value);
      else { this.status(`A room code has ${CODE_LENGTH} letters and digits.`, true); code.focus(); }
    };
    $('friends').onclick = () => this.open(true);
    $('create').onclick = () => { if (!this.busy) on.create(); };
    $('join').onclick = join;
    // Enter in this field must not start a game.
    code.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      join();
    };
    $('leave').onclick = () => on.leave();
    $('invite').onclick = async () => {
      const link = `${location.origin}${location.pathname}?${PARAM}=${$('roomcode').textContent}`;
      let label = 'Link copied';
      try { await navigator.clipboard.writeText(link); } catch { label = 'Copy failed'; prompt('Send this link to your friends:', link); }
      $('invite').textContent = label;
      setTimeout(() => { $('invite').textContent = 'Copy link'; }, 2000);
    };
  }

  /** The code in the page's address, if a friend's link was followed. */
  static invited() { return tidyCode(new URLSearchParams(location.search).get(PARAM) ?? ''); }
  static forgetInvite() {
    const url = new URL(location.href);
    url.searchParams.delete(PARAM);
    try { history.replaceState(null, '', url); } catch { /* not allowed on file: pages */ }
  }

  open(focus = false) {
    $('friends').hidden = true;
    $('meet').hidden = false;
    if (focus) $('create').focus({ preventScroll: true });
  }

  status(message: string, bad = false) {
    this.open();
    $('roomstatus').textContent = message;
    $('roomstatus').classList.toggle('bad', bad);
  }

  /** While connecting. */
  wait(message: string) {
    this.busy = true;
    this.status(message);
    for (const id of ['create', 'join']) $<HTMLButtonElement>(id).disabled = true;
  }

  ready() {
    this.busy = false;
    for (const id of ['create', 'join']) $<HTMLButtonElement>(id).disabled = false;
  }

  show(code: string, state: RoomState, playing: boolean) {
    this.ready();
    const { players, you, shared } = state, host = you === 0;
    $('friends').hidden = $('meet').hidden = true;
    $('inroom').hidden = false;
    $('roomcode').textContent = code;
    $('leave').textContent = host ? 'Close' : 'Leave';
    $('players').replaceChildren(...Array.from({ length: MAX_PLAYERS }, (_, i) => {
      const p = players[i], li = el('li', !p ? 'free' : i === you ? 'me' : '');
      if (!p) {
        li.textContent = shared.game === 'express' ? 'Free' : 'Computer';
        return li;
      }
      li.style.setProperty('--car', hex(p.color));
      li.append(el('span', '', `${p.name}${i === you ? ' (you)' : ''}`), el('small', '', `${worn(p.gear, 'car')?.name ?? CAR_SPECS[p.model].name}${i === 0 ? ', host' : ''}`));
      return li;
    }));
    $('plan').textContent = host ? players.length === 1 ? 'Send your friends the link or the code.' : 'Start when everyone is here.'
      : playing ? 'A game is on. You join the next one.' : 'Pick your driver, vehicle and colour below.';
  }

  /** Back to playing alone. */
  gone(reason = '') {
    this.ready();
    $('inroom').hidden = true;
    if (reason) this.status(reason, true);
    else {
      $('meet').hidden = true;
      $('friends').hidden = false;
      this.statusClear();
    }
  }

  private statusClear() { $('roomstatus').textContent = ''; }
}
