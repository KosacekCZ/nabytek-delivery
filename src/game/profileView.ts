import { $, el, formatMoney } from './hud.ts';
import { NAME_LENGTH, PlayerProfile } from './profile.ts';

const NAME_HELP = `Use 2 to ${NAME_LENGTH} letters or numbers.`;

/** The name row on the title screen, and the profile window behind it. */
export class ProfileView {
  private row = $('player');
  private dialog = $<HTMLDialogElement>('profile');

  /** `onChange` runs when the name or the records may be different. */
  constructor(private profile: PlayerProfile, private onChange: () => void) {
    // Typing must not start the race or press the game's shortcut keys.
    for (const box of [this.row, this.dialog]) box.addEventListener('keydown', (e) => e.stopPropagation());
    this.dialog.addEventListener('close', () => this.show());
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
    this.show();
  }

  private show() {
    const { name } = this.profile;
    if (name) {
      const who = el('span', '', 'Playing as ');
      who.append(el('b', '', name));
      return this.row.replaceChildren(who, button('Profile', () => this.open()));
    }
    this.row.replaceChildren(...this.nameField('', 'Your name', () => this.show()), button('Have a code?', () => this.open(), 'link'));
  }

  /** A text field that saves the name with its button or Enter. */
  private nameField(value: string, label: string, done: () => void) {
    const input = document.createElement('input'), note = el('small');
    Object.assign(input, { value, maxLength: NAME_LENGTH, placeholder: label, autocomplete: 'nickname', spellcheck: false });
    input.setAttribute('aria-label', label);
    note.setAttribute('role', 'status');
    const save = () => {
      if (!this.profile.rename(input.value)) return void (note.textContent = NAME_HELP);
      this.onChange();
      done();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
    return [input, button('Save', save), note];
  }

  private open() {
    this.fill();
    if (!this.dialog.open) this.dialog.showModal();
  }

  private fill(message = '') {
    const { data } = this.profile, parts: HTMLElement[] = [el('h2', '', data ? data.name : 'Bring your profile')];
    if (data) {
      const s = data.stats, list = el('dl');
      for (const [label, value] of [
        ['Money earned', formatMoney(s.money)], ['Races won', `${s.wins} of ${s.races}`], ['Express shifts', String(s.shifts)], ['Orders delivered', String(s.deliveries)], ['Furniture sold in races', String(s.pieces)],
      ]) {
        const line = el('div');
        line.append(el('dt', '', label), el('dd', '', value));
        list.append(line);
      }
      const name = el('div', 'field');
      name.append(...this.nameField(data.name, 'Name', () => this.fill('Name saved.')));
      const copy = button('Copy profile code', () => void this.copy(copy));
      parts.push(list, name, el('p', '', 'Your profile is saved in this browser only. Clearing site data deletes it. To use it on another device, or as a backup, copy the code.'), copy);
    } else parts.push(el('p', '', 'Paste the profile code from your other device.'));

    const paste = el('div', 'field'), input = document.createElement('input'), note = el('small', '', message);
    Object.assign(input, { placeholder: 'Paste a profile code', spellcheck: false, autocomplete: 'off' });
    input.setAttribute('aria-label', 'Profile code');
    note.setAttribute('role', 'status');
    const use = button('Use code', () => {
      const found = PlayerProfile.read(input.value), mine = this.profile.data;
      if (!found) return void (note.textContent = 'That is not a complete profile code. Copy it again.');
      // Say so before another player's totals are lost.
      if (mine && mine.id !== found.profile.id && use.textContent === 'Use code') {
        note.textContent = `This replaces ${mine.name} on this device with ${found.profile.name}, money and garage included. Best results are kept.`;
        use.textContent = 'Replace';
        return;
      }
      this.profile.use(found);
      this.onChange();
      this.fill(`Welcome back, ${found.profile.name}.`);
    });
    input.oninput = () => { use.textContent = 'Use code'; note.textContent = ''; };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); use.click(); } };
    paste.append(input, use, note);
    parts.push(paste, button('Close', () => this.dialog.close(), 'close'));
    this.dialog.replaceChildren(...parts);
  }

  private async copy(from: HTMLButtonElement) {
    const code = this.profile.code();
    try {
      await navigator.clipboard.writeText(code);
      from.textContent = 'Copied';
    } catch {
      // The browser refused, so show the code to copy by hand.
      const area = document.createElement('textarea');
      Object.assign(area, { value: code, readOnly: true, rows: 4 });
      area.setAttribute('aria-label', 'Your profile code');
      from.replaceWith(area);
      area.select();
    }
  }
}

function button(label: string, onclick: () => void, className = '') {
  const b = document.createElement('button');
  return Object.assign(b, { type: 'button', textContent: label, className, onclick });
}
