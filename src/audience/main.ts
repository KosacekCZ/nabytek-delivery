import './style.css';
import { AUDIENCE, type Board, type Purse } from '../net/audience.ts';
import { CODE_LENGTH, joinRoom, tidyCode } from '../net/peer.ts';
import { Spectator } from '../net/room.ts';
import { CITY_EVENTS } from '../sim/cityEvents.ts';

/** The page for phones: bets on the players and votes on what happens in the city. The host's computer does the sums. */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, className = '', text = '') => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};
const money = (n: number) => `${Math.round(n).toLocaleString('cs')} Kč`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Private windows may refuse to store anything. */
const store = {
  get: (key: string) => { try { return localStorage.getItem(`nabytek.audience.${key}`); } catch { return null; } },
  set: (key: string, value: string) => { try { localStorage.setItem(`nabytek.audience.${key}`, value); } catch { /* it lasts as long as the page */ } },
};
const id = store.get('id') ?? Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
store.set('id', id);

let code = tidyCode(new URLSearchParams(location.search).get('room') ?? ''), name = store.get('name') ?? '';
let seat: Spectator | null = null, busy = false, stopped = true;
let board: Board | null = null, purse: Purse | null = null, chip: number = AUDIENCE.chips[0];

const say = (text: string) => { $('status').textContent = text; };

function ask() {
  stopped = true;
  $('enter').hidden = false;
  $('show').hidden = true;
  $<HTMLInputElement>('name').value = name;
  $<HTMLInputElement>('code').value = code;
  $('coderow').hidden = code.length === CODE_LENGTH;
}
$('enter').onsubmit = (e) => {
  e.preventDefault();
  code = tidyCode($<HTMLInputElement>('code').value);
  name = $<HTMLInputElement>('name').value.trim();
  if (code.length !== CODE_LENGTH) return say(`A room code has ${CODE_LENGTH} letters and digits.`);
  store.set('name', name);
  $('enter').hidden = true;
  stopped = false;
  void connect();
};

async function connect() {
  if (busy || seat || stopped) return;
  busy = true;
  say(board ? 'Connecting again…' : 'Looking for the room…');
  try {
    const s = new Spectator(await joinRoom(code), 'phone', id, name);
    seat = s;
    s.onBoard = (b) => { board = b; say(''); show(); };
    s.onPurse = (p) => { purse = p; show(); };
    s.onEnd = (reason, refused) => {
      seat = null;
      say(reason);
      if (refused) ask();
      else retry();
    };
  } catch (error) {
    say((error as Error).message);
    if (board) retry();
    else { $('coderow').hidden = false; ask(); $('coderow').hidden = false; }
  }
  busy = false;
}
const retry = () => setTimeout(() => { if (!document.hidden) void connect(); }, 2500);
// A locked phone loses the connection.
document.addEventListener('visibilitychange', () => { if (!document.hidden) void connect(); });

/** Only what has changed is built again, so that a button is not replaced under a finger. */
const built: Record<string, string> = {};
function put(target: string, key: unknown, make: () => Node[]) {
  const text = JSON.stringify(key);
  if (built[target] === text) return;
  built[target] = text;
  $(target).replaceChildren(...make());
}

function show() {
  if (!board) return;
  const b = board, mine = purse, live = b.stage === 'live';
  $('show').hidden = false;
  $('purse').hidden = !mine;
  $('purse').textContent = mine ? money(mine.money) : '';
  $('stage').textContent = b.stage === 'room' ? 'The game has not started yet. Bets open when it does.' : b.stage === 'over' ? 'The game is over. Wait for the next one.' : `${b.mode}${b.clock >= 0 ? `, ${clock(b.clock)} left` : ''}${b.finale ? ', final minute' : b.event >= 0 ? `, ${CITY_EVENTS[b.event].name}` : ''}`;

  $('vote').hidden = !b.ballot;
  if (b.ballot) {
    const { options, counts, seconds } = b.ballot;
    $('votetime').textContent = `Voting ends in ${seconds} s. You can change your mind.`;
    put('options', [options, counts, mine?.vote], () => options.map((k, i) => {
      const button = el('button', mine?.vote === k ? 'on' : '', CITY_EVENTS[k].name.replace('!', '')) as HTMLButtonElement;
      button.append(el('small', '', CITY_EVENTS[k].text), el('b', '', `${counts[i]} ${counts[i] === 1 ? 'vote' : 'votes'}`));
      button.setAttribute('aria-pressed', String(mine?.vote === k));
      button.onclick = () => { navigator.vibrate?.(15); seat?.send({ t: 'vote', kind: k }); };
      return button;
    }));
  }

  $('won').hidden = b.stage !== 'over' || mine?.won === null || mine?.won === undefined;
  if (mine?.won !== null && mine?.won !== undefined) $('won').textContent = mine.won ? `Your bets paid ${money(mine.won)}.` : 'Your bets are lost. Better luck next time.';
  $('won').className = mine?.won ? 'good' : '';

  $('bettitle').textContent = b.open ? 'Who will win?' : b.stage === 'room' ? 'In the room' : b.stage === 'over' ? 'Final result' : b.players.length > 1 ? 'Bets are closed' : 'Nobody to bet on';
  $('chips').hidden = !b.open;
  put('chips', [chip, mine?.money], () => [...AUDIENCE.chips, 0].map((c) => {
    const button = el('button', chip === c ? 'on' : '', c ? c.toLocaleString('cs') : 'All in') as HTMLButtonElement;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(chip === c));
    button.disabled = c > (mine?.money ?? 0);
    button.onclick = () => { chip = c; show(); };
    return button;
  }));
  const order = b.players.map((p, i) => ({ ...p, i }));
  if (b.stage !== 'room') order.sort((x, y) => x.rank - y.rank);
  const stake = chip || (mine?.money ?? 0), can = live && b.open && !!mine && stake > 0 && stake <= mine.money;
  put('players', [order, can, stake, b.stage], () => order.map((p) => {
    const li = el('li'), who = el('span', '', p.name);
    li.style.setProperty('--car', `#${p.color.toString(16).padStart(6, '0')}`);
    if (b.stage !== 'room') who.append(el('small', '', [p.label || money(p.money), p.out ? 'under arrest' : '', p.price && !p.out ? `bounty ${money(p.price)}` : ''].filter(Boolean).join(', ')));
    li.append(who);
    if (b.open) {
      const button = el('button', 'bet', `Bet ${p.odds.toFixed(1)}×`) as HTMLButtonElement;
      button.disabled = !can;
      button.setAttribute('aria-label', `Bet ${money(stake)} on ${p.name}, pays ${p.odds.toFixed(1)} times as much`);
      button.onclick = () => { navigator.vibrate?.(15); seat?.send({ t: 'bet', on: p.i, value: chip || (purse?.money ?? 0) }); };
      li.append(button);
    }
    return li;
  }));
  put('mine', mine?.bets, () => (mine?.bets ?? []).map((m) => el('li', '', `${money(m.value)} on ${b.players[m.on]?.name}, pays ${money(m.value * m.odds)}`)));

  put('rich', [b.rich, b.viewers], () => {
    const list = el('ol');
    list.append(...b.rich.map((v) => { const li = el('li'); li.append(el('span', '', v.name), el('b', '', money(v.money))); return li; }));
    return [el('h2', '', `Best of the audience (${b.viewers} watching)`), list];
  });
}

ask();
