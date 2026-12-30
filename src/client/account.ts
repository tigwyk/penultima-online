import type { Denial } from '../shared/protocol.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const RETRY_MS = 5_000;

interface Character {
  name: string;
  present: boolean;
  /** Until it vanishes from the world, when nobody plays it. */
  seconds: number | null;
}

interface Account {
  email: string;
  admin: boolean;
  agreed: boolean;
  ban: { reason: string; until: string | null } | null;
  characters: Character[];
}

export const DENIALS: Record<Denial, string> = {
  taken: 'Somebody else has that name. Choose another.',
  reserved: 'That name could pass for the game itself or for another player. Choose another.',
  full: 'You already have two characters.',
  playing: 'Your other character is still in the world.',
  agree: 'Agree to the rules first.',
  crowded: 'The world is full right now. Try again in a few minutes.',
};

const login = $<HTMLFormElement>('#login');
const confirmForm = $<HTMLFormElement>('#confirm');
const panel = $('#account');
const agree = $<HTMLFormElement>('#agree');
const newCharacter = $<HTMLFormElement>('#new-character');
const status = $('#status');
const removal = $<HTMLDialogElement>('#remove');

/** The parts of the title screen that have to do with accounts and with choosing a character. */
export class AccountScreen {
  private readonly onPlay: (name: string) => void;
  /** From a link in an email. */
  private link: string | null = null;
  private account: Account | null = null;
  private linksPrinted = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether it is on the screen, which may change while the server is asked something. */
  private shown = false;

  constructor(onPlay: (name: string) => void) {
    this.onPlay = onPlay;
    const takeLink = () => {
      const [, link] = /^#sign-in=([\w-]+)$/.exec(location.hash) ?? [];
      if (!link) return false;
      this.link = link;
      history.replaceState(null, '', location.pathname); // or it would stay in the history
      return true;
    };
    takeLink();
    addEventListener('hashchange', () => { if (takeLink() && this.shown) void this.show(); });

    on(login, async (form) => {
      const { ok, status: code } = await post('link', { email: form.get('email') });
      status.textContent = ok && this.linksPrinted ? 'No email is sent yet. Your link is in the window where the server runs; open it within 15 minutes.'
        : ok ? 'If this address may play, a link is on its way. It works once, for 15 minutes.'
        : code === 429 ? 'Too many links were asked for. Try again in an hour.'
        : code === 400 ? 'That is no email address.' : 'The server does not answer. Try again in a moment.';
    });
    on(confirmForm, async () => {
      const { ok, status: code } = await post('sign-in', { link: this.link });
      if (!ok && code !== 403) {
        status.textContent = 'The server does not answer. Try again in a moment.';
        return;
      }
      this.link = null;
      await this.show(ok ? '' : 'This link was used already or is too old. Ask for a new one.');
    });
    on(agree, async () => this.after(await post('agree', {})));
    on(newCharacter, async (form) => { this.play(String(form.get('name')).trim()); });
    $('#sign-out').addEventListener('click', async () => this.after(await post('sign-out', {})));
    $('#sign-out-everywhere').addEventListener('click', async () => this.after(await post('sign-out', { everywhere: true })));
    $('#delete-account').addEventListener('click', () => this.askRemoval(
      `Delete the account ${this.account!.email}, its characters and all they have? This cannot be undone. While players need an invitation, you will need a new one to return.`,
      this.account!.email, 'delete-account', 'email',
    ));
  }

  /** Shows whatever comes first: a link to confirm, the sign-in, or the account. */
  async show(message = ''): Promise<void> {
    this.hide();
    this.shown = true;
    status.textContent = message;
    if (this.link) {
      confirmForm.hidden = false;
      confirmForm.querySelector('button')!.focus();
      return;
    }
    const found = await this.load();
    if (!this.shown || this.link) return;
    if (!found) {
      status.textContent = `${message} The server does not answer. Trying again…`.trim();
      this.timer = setTimeout(() => { void this.show(message); }, RETRY_MS);
      return;
    }
    this.account = found.account;
    this.linksPrinted = found.linksPrinted;
    if (!found.account) {
      $('#invited').hidden = !found.inviteOnly;
      login.hidden = false;
      login.querySelector('input')!.focus();
      return;
    }
    this.fill(found.account);
  }

  hide(): void {
    this.shown = false;
    clearTimeout(this.timer);
    login.hidden = confirmForm.hidden = panel.hidden = true;
    if (removal.open) removal.close();
  }

  /** Whether there is an account that can enter the world as this character. */
  async owns(name: string): Promise<boolean> {
    const account = (await this.load())?.account;
    return !this.link && !!account && !account.ban && account.agreed && account.characters.some((own) => own.name === name);
  }

  private async load(): Promise<{ account: Account | null; inviteOnly: boolean; linksPrinted: boolean } | null> {
    try {
      const response = await fetch('/api/me');
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  private fill({ email, admin, agreed, ban, characters }: Account): void {
    panel.hidden = false;
    $('#who').textContent = `Signed in as ${email}`;
    $('#to-admin').hidden = !admin;
    $('#ban').hidden = !ban;
    $('#ban').textContent = ban && `You are banned ${ban.until ? `until ${new Date(ban.until).toLocaleString()}` : 'for good'}. The reason: ${ban.reason}`;
    agree.hidden = agreed || !!ban;
    const list = $('#characters');
    list.hidden = !agreed || !!ban;
    newCharacter.hidden = list.hidden || characters.length >= 2;
    list.replaceChildren(...characters.map(({ name }) => {
      const row = document.createElement('div');
      const play = button(`Play ${name}`, () => this.play(name));
      const remove = button('Delete', () => this.askRemoval(
        `Delete ${name} and everything ${name} has? This cannot be undone.`, name, 'delete-character', 'name',
      ), `Delete ${name}`);
      play.className = 'primary';
      remove.className = 'danger';
      row.append(play, remove);
      return row;
    }));
    list.querySelector('button')?.focus();
    this.countDown(ban ? undefined : characters.find(({ present }) => present), performance.now());
  }

  /** Only one character can be in the world, and one whose player left stays there for a while. */
  private countDown(there: Character | undefined, since: number): void {
    const note = $('#there');
    note.hidden = !there;
    if (!there) return;
    const left = there.seconds === null ? null : Math.ceil(there.seconds - (performance.now() - since) / 1_000);
    if (left !== null && left <= 0) {
      void this.show(status.textContent!);
      return;
    }
    note.textContent = left === null ? `${there.name} is being played elsewhere.`
      : `${there.name} is still in the world for ${left} s. Until then you can only play ${there.name}.`;
    this.timer = setTimeout(() => this.countDown(there, since), 1_000);
  }

  private play(name: string): void {
    this.hide();
    this.onPlay(name);
  }

  private async after({ ok }: { ok: boolean }): Promise<void> {
    await this.show(ok ? '' : 'That did not work. Try again.');
  }

  private askRemoval(question: string, answer: string, action: string, field: string): void {
    removal.querySelector('p')!.textContent = question;
    removal.querySelector('span')!.textContent = `Type ${answer} to confirm`;
    const input = removal.querySelector('input')!;
    input.value = '';
    removal.onclose = async () => {
      if (removal.returnValue !== 'delete') return;
      if (input.value.trim().toLowerCase() !== answer.toLowerCase()) {
        status.textContent = `Nothing was deleted, because you did not type ${answer}.`;
        return;
      }
      const { ok, status: code } = await post(action, { [field]: answer });
      await this.show(ok ? 'Deleted.' : code === 409 ? 'That cannot be deleted while it is in the world. Wait until it has left.' : 'That did not work. Try again.');
    };
    removal.returnValue = '';
    removal.showModal();
  }
}

function on(form: HTMLFormElement, work: (values: FormData) => Promise<void>): void {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button')!;
    if (submit.disabled) return;
    submit.disabled = true; // or a second press would count as a second request
    await work(new FormData(form)).finally(() => { submit.disabled = false; });
  });
}

async function post(action: string, body: object): Promise<{ ok: boolean; status: number }> {
  try {
    return await fetch(`/api/${action}`, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    return { ok: false, status: 0 };
  }
}

function button(text: string, onClick: () => void, label = text): HTMLButtonElement {
  const made = document.createElement('button');
  made.type = 'button';
  made.textContent = text;
  made.ariaLabel = label;
  made.addEventListener('click', onClick);
  return made;
}
