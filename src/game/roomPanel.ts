import { CODE_LENGTH, tidyCode } from '../net/peer.ts';
import { MAX_PLAYERS } from '../net/protocol.ts';
import type { RoomState } from '../net/room.ts';
import { CAR_SPECS } from '../sim/config.ts';
import { worn } from './cosmetics.ts';
import { $, el, hex } from './hud.ts';
import { audienceLink, playLink, screenLink } from './links.ts';

/** Links to a room look like this: …/?room=ABCDE */
const PARAM = 'room';

/** The part of the menu where friends get together. */
export class RoomPanel {
  private busy = false;

  constructor(on: { create(): void; join(code: string): void; leave(): void; screen(code: string): void }) {
    const code = $<HTMLInputElement>('code');
    code.oninput = () => { code.value = tidyCode(code.value); };
    const enter = (go: (code: string) => void) => {
      if (this.busy) return;
      if (code.value.length === CODE_LENGTH) go(code.value);
      else { this.status(`A room code has ${CODE_LENGTH} letters and digits.`, true); code.focus(); }
    };
    const join = () => enter((c) => on.join(c));
    $('watchhere').onclick = () => enter((c) => on.screen(c));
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
    const copies = (id: string, link: (code: string) => string, ask: string) => {
      const button = $(id), usual = button.textContent;
      button.onclick = async () => {
        const url = link($('roomcode').textContent!);
        let label = 'Link copied';
        try { await navigator.clipboard.writeText(url); } catch { label = 'Copy failed'; prompt(ask, url); }
        button.textContent = label;
        setTimeout(() => { button.textContent = usual; }, 2000);
      };
    };
    copies('invite', playLink, 'Send this link to your friends:');
    copies('audience', audienceLink, 'Send this link to everyone who wants to watch:');
    $('bigscreen').onclick = () => { window.open(screenLink($('roomcode').textContent!), '_blank'); };
  }

  /** The code in the page's address, if a friend's link was followed. */
  static invited() { return tidyCode(new URLSearchParams(location.search).get(PARAM) ?? ''); }
  /** Whether that link was for a big screen. */
  static onScreen() { return new URLSearchParams(location.search).has('screen'); }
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

  show(code: string, state: RoomState, playing: boolean, watching: { screens: number; phones: number } | null) {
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
    $('watching').textContent = watching && (watching.phones || watching.screens) ? [watching.phones && `${watching.phones} in the audience`, watching.screens && `${watching.screens} big ${watching.screens === 1 ? 'screen' : 'screens'}`].filter(Boolean).join(', ') : 'Others can watch, vote and bet on their phones.';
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
