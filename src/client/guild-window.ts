import {
  AID_MS, GUILD_COST, MAX_GUILD_NAME, MAX_GUILD_SIGN, MOST_MEMBERS, STAND_DOWN_MS, WAR_GOAL, isGuildName, isGuildSign, mayRemove,
  type GuildCommand, type GuildNews, type GuildView, type InvitationView, type MemberView, type Victory,
} from '../shared/guilds.ts';
import type { Corpse } from '../shared/items.ts';
import { cleanSpeech, isValidName, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { button, hide } from './house-windows.ts';
import { ItemWindow } from './item-window.ts';

/** What this window needs from the world behind it. */
export interface GuildGround {
  ownId(): number;
  writeTo(name: string): void;
  setTyping(typing: boolean): void;
  notice(text: string): void;
  /** Asks something; to close the question is no. */
  confirm(title: string, text: string, yes: string, act: () => void): void;
  /** Shows a list of choices under a button. */
  openMenu(choices: [text: string, act: () => void][], under: HTMLElement): void;
}

const MINUTE_MS = 60_000;
const STAND_DOWN = `${STAND_DOWN_MS / MINUTE_MS} minutes`;
/** The times shown are not told again by the server while they pass. */
const REFRESH_MS = 20_000;
const count = (amount: number, what: string) => `${amount} ${what}${amount === 1 ? '' : 's'}`;
const and = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** Rounded up, so that nothing is over before it says so. */
export function spanOf(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE_MS));
  if (minutes < 120) return count(minutes, 'minute');
  const hours = Math.ceil(minutes / 60);
  return hours < 48 ? count(hours, 'hour') : count(Math.ceil(hours / 24), 'day');
}

/** What happened in the guild, in words for a member. */
export function newsOf(news: GuildNews, name: string, own: boolean): string {
  switch (news) {
    case 'founded': return `You founded the guild ${name}. Press P or the Guild button to invite others.`;
    case 'invited': return `You asked ${name} to join your guild.`;
    case 'declined': return `${name} does not want to join your guild.`;
    case 'joined': return own ? 'You joined the guild. Type /g before what you say to talk to it, wherever you are.' : `${name} joined your guild.`;
    case 'left': return own ? 'You are no longer in the guild.' : `${name} is no longer in your guild.`;
    case 'removed': return 'You were removed from the guild.';
    case 'removing': return `You were removed from the guild. As a fighter you leave in ${STAND_DOWN}, and can be attacked until then.`;
    case 'leader': return own ? 'You are now the leader of your guild.' : `${name} is now the leader of your guild.`;
    case 'officer': return own ? 'You are now an officer of your guild, and can invite and remove members.' : `${name} is now an officer of your guild.`;
    case 'member': return own ? 'You are no longer an officer of your guild.' : `${name} is no longer an officer of your guild.`;
    case 'disbanded': return `The guild ${name} is no more.`;
    case 'renamed': return `Your guild has a new name or sign: ${name}. An admin changed it.`;
    case 'fighting': return 'You are a fighter now. In a war, the fighters of the other guild can attack you, and you them, anywhere but in town and in houses.';
    case 'standingDown': return `You stop being a fighter in ${STAND_DOWN}. Until then you can be attacked.`;
    case 'resting': return 'You are no longer a fighter. Nobody can attack you in a war.';
    case 'challenging': return `Your guild challenges ${name} to a war. Their leader has a day to answer.`;
    case 'challenged': return `${name} challenges your guild to a war. Your leader has a day to answer.`;
    case 'refused': return `There will be no war with ${name}.`;
    case 'war': return `Your guild is at war with ${name}! Only those who chose to be fighters can attack each other.`;
    case 'peaceOffered': return `Your guild offers peace to ${name}.`;
    case 'peaceAsked': return `${name} offers peace to your guild.`;
    case 'peace': return `Your guild and ${name} have made peace.`;
    case 'draw': return `The war with ${name} is over. As many fell on both sides, so nobody won.`;
    case 'scored': return `${name} of the enemy has fallen.`;
    case 'lost': return own ? 'Your fall counts for the enemy.' : `${name} of your guild has fallen to the enemy.`;
  }
}

export function victoryOf({ winner, loser, how }: { winner: string; loser: string; how: Victory }): string {
  return `${winner} won the war against ${loser}${{ count: `, of whom ${WAR_GOAL} fell`, givenUp: ', who gave up', time: ': more of them fell in seven days', ended: ', who are no more' }[how]}.`;
}

/** The guild of the player, or how to get into one. */
export class GuildWindow {
  private readonly ground: GuildGround;
  private readonly send: (message: ClientMessage) => void;
  readonly window: ItemWindow;
  private guild: GuildView | null = null;
  private invitations: InvitationView[] = [];
  /** When that was told, on the clock of the page. */
  private toldAt = 0;
  private readonly about = paragraph('');
  private readonly asked = document.createElement('ul');
  private readonly name = document.createElement('input');
  private readonly sign = document.createElement('input');
  private readonly founding = this.form([['Name', this.name, MAX_GUILD_NAME], ['Sign, 2 to 4 letters, shown behind your name', this.sign, MAX_GUILD_SIGN]], `Found a guild (${GUILD_COST.toLocaleString('en')} gold)`, () => {
    const [name, sign] = [cleanSpeech(this.name.value), cleanSpeech(this.sign.value).toUpperCase()];
    if (!isGuildName(name)) return 'The name takes 3 to 24 letters. Spaces, hyphens and apostrophes may go between them.';
    if (!isGuildSign(sign)) return 'The sign takes 2 to 4 letters.';
    return { do: 'found', name, sign };
  });
  private readonly fight = document.createElement('div');
  private readonly wars = document.createElement('div');
  private readonly enemy = document.createElement('input');
  private readonly challenging = this.form([['Challenge a guild, by its name or sign', this.enemy, MAX_GUILD_NAME]], 'Challenge them to a war', () => {
    const name: string = cleanSpeech(this.enemy.value);
    const sign = name.toUpperCase();
    return isGuildName(name) || isGuildSign(sign) ? { do: 'challenge', name: isGuildSign(sign) ? sign : name } : 'That is not the name or sign of a guild.';
  });
  private readonly membersTitle = heading('Members');
  private readonly members = document.createElement('ul');
  private readonly guest = document.createElement('input');
  private readonly inviting = this.form([['Invite someone who is playing, by name', this.guest, 16]], 'Invite', () => {
    const name = cleanSpeech(this.guest.value);
    return isValidName(name) ? { do: 'invite', name } : 'That is not a name.';
  });
  private readonly leave = button('Leave the guild', () => this.askLeave());
  private readonly disband = button('Disband the guild', () => {
    const { name, wars } = this.guild!;
    this.ground.confirm(`Disband ${name}?`, `The guild is gone for good${wars.length > 0 ? ', and its wars are lost' : ''}. You do not get back what it cost.`, 'Disband it', () => this.ask({ do: 'disband' }));
  }, 'danger');

  constructor(root: HTMLElement, ground: GuildGround, send: (message: ClientMessage) => void, signal: AbortSignal) {
    this.ground = ground;
    this.send = send;
    this.window = new ItemWindow(root, 'Guild', () => hide(this.window), signal);
    this.window.content.className = 'house guild';
    this.window.content.append(this.about, this.asked, this.founding, this.fight, this.wars, this.challenging, this.membersTitle, this.members, this.inviting, this.leave, this.disband);
    this.window.moveTo(12, 12);
    this.window.element.hidden = true;
    this.show();
    const timer = setInterval(() => { if (!this.window.element.hidden) this.show(); }, REFRESH_MS);
    signal.addEventListener('abort', () => clearInterval(timer));
  }

  toggle(): void {
    if (!this.window.element.hidden) return hide(this.window);
    this.show();
    this.window.element.hidden = false;
    this.window.raise();
  }

  /** Whether the player can ask others in. */
  get mayInvite(): boolean {
    return this.guild !== null && this.own?.rank !== 'member';
  }

  invite(name: string): void {
    this.ask({ do: 'invite', name });
  }

  /** Whether it is no crime to take from this corpse, because it was an enemy in a war. */
  isSpoil(corpse: Corpse): boolean {
    return this.guild !== null && this.own?.fights === true && corpse.foes?.includes(this.guild.id) === true;
  }

  /** Shows what the server says about guilds. */
  receive(message: Extract<ServerMessage, { type: 'guild' }>): void {
    const { guild, invitations } = message;
    for (const { id, name, sign, by } of invitations) {
      if (!this.invitations.some((one) => one.id === id)) this.ground.notice(`${by} asks you to join the guild ${name} [${sign}]. Press P or the Guild button to answer.`);
    }
    if ((this.guild === null) !== (guild === null)) for (const input of [this.name, this.sign, this.enemy, this.guest]) input.value = '';
    Object.assign(this, { guild, invitations, toldAt: Date.now() });
    this.show();
  }

  private get own(): MemberView | undefined {
    return this.guild?.members.find(({ id }) => id === this.ground.ownId());
  }

  private ask(command: GuildCommand): void {
    this.send({ type: 'guild', ...command });
  }

  private show(): void {
    const { guild, own, invitations } = this;
    // What is made anew here must not take the keyboard from whoever uses it.
    const focused = document.activeElement instanceof HTMLButtonElement && this.window.content.contains(document.activeElement) ? document.activeElement : null;
    this.window.rename(guild ? `${guild.name} [${guild.sign}]` : 'Guild');
    this.asked.hidden = guild !== null || invitations.length === 0;
    this.founding.hidden = guild !== null;
    for (const part of [this.fight, this.wars, this.membersTitle, this.members, this.leave]) part.hidden = guild === null;
    this.challenging.hidden = this.disband.hidden = own?.rank !== 'leader';
    this.inviting.hidden = !this.mayInvite;
    if (!guild || !own) {
      this.about.textContent = 'You are in no guild. Whoever leads one, or is an officer, can invite you. Or found your own.';
      this.asked.replaceChildren(...invitations.map(({ id, name, sign, by, members, wars }) => row(
        `${by} asks you to join ${name} [${sign}]. It has ${count(members, 'member')} and is at war with ${wars.length > 0 ? and(wars) : 'nobody'}. You only fight if you choose to.`,
        [labelled(button('Join', () => this.ask({ do: 'answer', id, yes: true }), 'primary'), `Join ${name}`), labelled(button('No', () => this.ask({ do: 'answer', id, yes: false })), `Do not join ${name}`)],
      )));
    } else {
      this.about.textContent = `${guild.members.length} of ${MOST_MEMBERS} members, ${guild.members.filter(({ playing }) => playing).length} playing. Wars won: ${guild.won}, lost: ${guild.lost}. Type /g before what you say to talk to all of them.`;
      this.showFight(own);
      this.showWars(guild, own.rank === 'leader');
      this.members.replaceChildren(...guild.members.map((member) => this.memberRow(member, own)));
      this.leave.disabled = own.leaving === true;
    }
    if (focused && !focused.isConnected) {
      const label = focused.ariaLabel ?? focused.textContent;
      [...this.window.content.querySelectorAll('button')].find((one) => (one.ariaLabel ?? one.textContent) === label)?.focus({ preventScroll: true });
    }
  }

  /** Of a time that the server told. */
  private left(ms: number): string {
    return spanOf(ms - (Date.now() - this.toldAt));
  }

  private showFight({ fights, left, leaving }: MemberView): void {
    const text = leaving ? `You leave the guild in ${this.left(left!)}. Until then you are a fighter and can be attacked.`
      : left !== undefined ? `You stop being a fighter in ${this.left(left)}. Until then you can be attacked.`
        : fights ? 'You are a fighter: in a war, enemy fighters can attack you, and you them.' : 'You are no fighter: nobody can attack you in a war.';
    this.fight.replaceChildren(paragraph(text), ...(leaving ? [] : [
      fights && left === undefined ? button('Stop being a fighter', () => this.ask({ do: 'fight', on: false }))
        : button(fights ? 'Stay a fighter' : 'Become a fighter', () => (fights ? this.ask({ do: 'fight', on: true }) : this.askFight())),
    ]));
  }

  private askFight(): void {
    const { wars } = this.guild!;
    this.ground.confirm('Become a fighter?', `${wars.length > 0 ? `The fighters of ${and(wars.map(({ enemy }) => enemy.name))} can attack you from now on` : 'Your guild is in no war now. In any that comes, the fighters of the other guild can attack you'}, and you them, anywhere but in town and in houses. `
      + `If you die in such a fight, you keep what you had: only you can open your corpse, except in the Lawless Lands. For ${AID_MS / 1_000} seconds after each blow only fighters of your guild can heal you. You can stop at any time, which takes ${STAND_DOWN}.`, 'Become a fighter', () => this.ask({ do: 'fight', on: true }));
  }

  private showWars({ wars, challenges }: GuildView, leads: boolean): void {
    const rows = [
      ...wars.map(({ id, enemy, ours, theirs, left, peace }) => row(
        `${enemy.name} [${enemy.sign}]: ${ours} of them fell, ${theirs} of you. The first side to fell ${WAR_GOAL} wins, or whoever leads in ${this.left(left)}.${peace ? peace === 'ours' ? ' You have offered peace.' : ' They offer peace.' : ''}`,
        leads ? [
          ...(peace === 'ours' ? [] : [labelled(button(peace ? 'Make peace' : 'Offer peace', () => this.ask({ do: 'peace', id })), `${peace ? 'Make' : 'Offer'} peace with ${enemy.name}`)]),
          labelled(button('Give up', () => this.ground.confirm(`Give up against ${enemy.name}?`, 'The war is over at once, and your guild has lost it.', 'Give up', () => this.ask({ do: 'giveUp', id }))), `Give up against ${enemy.name}`),
        ] : [],
      )),
      ...challenges.map(({ id, enemy, ours, left }) => row(
        ours ? `You challenge ${enemy.name} [${enemy.sign}] to a war. They can answer for ${this.left(left)}.` : `${enemy.name} [${enemy.sign}] challenges you to a war. ${leads ? 'You' : 'Your leader'} can answer for ${this.left(left)}.`,
        !leads ? [] : ours ? [labelled(button('Take it back', () => this.ask({ do: 'war', id, yes: false })), `Take back the challenge to ${enemy.name}`)]
          : [labelled(button('Accept the war', () => this.ask({ do: 'war', id, yes: true })), `Accept the war with ${enemy.name}`), labelled(button('Decline', () => this.ask({ do: 'war', id, yes: false })), `Decline the war with ${enemy.name}`)],
      )),
    ];
    const list = document.createElement('ul');
    list.append(...rows);
    this.wars.replaceChildren(heading('Wars'), rows.length > 0 ? list : paragraph('Your guild is at war with nobody.'));
  }

  private memberRow(member: MemberView, own: MemberView): HTMLElement {
    const { id, name, title, rank, playing, fights, leaving } = member;
    const choices: [string, () => void][] = [];
    if (id !== own.id) {
      if (playing) choices.push([`Message ${name}`, () => this.ground.writeTo(name)]);
      if (own.rank === 'leader') {
        choices.push(rank === 'officer' ? [`Make ${name} an ordinary member`, () => this.ask({ do: 'rank', id, rank: 'member' })] : [`Make ${name} an officer`, () => this.ask({ do: 'rank', id, rank: 'officer' })]);
        choices.push([`Make ${name} the leader`, () => this.ground.confirm(`Make ${name} the leader?`, `You get their rank, and only they can give the guild back.`, `Make ${name} the leader`, () => this.ask({ do: 'rank', id, rank: 'leader' }))]);
      }
      if (mayRemove(own.rank, rank) && !leaving) choices.push([`Remove ${name}`, () => this.ground.confirm(`Remove ${name}?`, `They can only come back if someone invites them again.${fights ? ` As a fighter they leave in ${STAND_DOWN}.` : ''}`, `Remove ${name}`, () => this.ask({ do: 'remove', id }))]);
    }
    const what = [rank === 'member' ? null : rank, playing ? 'playing' : null, fights ? 'fighter' : null, leaving ? 'leaving' : null].filter(Boolean).join(', ');
    const more: HTMLButtonElement = labelled(button('…', () => this.ground.openMenu(choices, more)), `What to do with ${name}`);
    const line = row([name, title].filter(Boolean).join(', '), choices.length > 0 ? [more] : []);
    line.classList.toggle('away', !playing);
    line.classList.add('member');
    if (what) {
      const note = document.createElement('small');
      note.textContent = what[0]!.toUpperCase() + what.slice(1);
      line.firstElementChild!.append(note);
    }
    return line;
  }

  private askLeave(): void {
    const { name, members } = this.guild!;
    const { fights, rank } = this.own!;
    this.ground.confirm(`Leave ${name}?`, `${members.length === 1 ? 'You are the last member, so the guild is then no more.' : rank === 'leader' ? 'An officer, or else the member who joined first, becomes the leader.' : 'You can only come back if someone invites you again.'}${fights ? ` As a fighter you leave in ${STAND_DOWN}, and can be attacked until then.` : ''}`, 'Leave', () => this.ask({ do: 'leave' }));
  }

  /** What is typed in stays there until it can be sent. */
  private form(fields: [title: string, input: HTMLInputElement, most: number][], submit: string, read: () => GuildCommand | string): HTMLFormElement {
    const form = document.createElement('form');
    for (const [title, input, most] of fields) {
      const label = document.createElement('label');
      Object.assign(input, { maxLength: most, required: true, autocomplete: 'off' });
      input.addEventListener('focus', () => this.ground.setTyping(true));
      input.addEventListener('blur', () => this.ground.setTyping(false));
      label.append(title, input);
      form.append(label);
    }
    form.append(button(submit, null));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const command = read();
      if (typeof command === 'string') return this.ground.notice(command);
      this.ask(command);
      if (command.do !== 'found') for (const [, input] of fields) input.value = '';
      (document.activeElement as HTMLElement | null)?.blur(); // or the keys would not walk
    });
    return form;
  }
}

/** Players write names, so they only ever go into `textContent`. */
function paragraph(text: string): HTMLElement {
  const element = document.createElement('p');
  element.textContent = text;
  return element;
}

function heading(text: string): HTMLElement {
  const element = document.createElement('h3');
  element.textContent = text;
  return element;
}

function row(text: string, buttons: HTMLElement[]): HTMLElement {
  const element = document.createElement('li');
  element.append(paragraph(text), ...buttons);
  return element;
}

function labelled(element: HTMLButtonElement, label: string): HTMLButtonElement {
  element.ariaLabel = label;
  return element;
}
