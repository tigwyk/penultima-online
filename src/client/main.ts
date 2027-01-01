import Phaser from 'phaser';
import { CLOSE, type ServerMessage } from '../shared/protocol.ts';
import type { Choice } from '../shared/templates.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { AccountScreen, DENIALS } from './account.ts';
import { drawBar } from './bar.ts';
import { Chat } from './chat.ts';
import { connect } from './connection.ts';
import { askChoice, hideChoice } from './create.ts';
import { loadCursors } from './cursors.ts';
import { loadMap } from './load-map.ts';
import { startMusic } from './music.ts';
import { showRestart } from './restart.ts';
import { startSounds } from './sounds.ts';
import { showTitle } from './title.ts';
import { WorldScene } from './world-scene.ts';

loadCursors();
const mapLoading = loadMap();
mapLoading.catch(() => {}); // reported when someone tries to play

const status = document.querySelector<HTMLElement>('#status')!;
const bar = document.querySelector<HTMLElement>('#bar')!;
const retrying = document.querySelector<HTMLElement>('#retrying')!;
const stopButton = document.querySelector<HTMLButtonElement>('#stop')!;
const leaveButton = document.querySelector<HTMLButtonElement>('#leave')!;

drawBar();
let hideTitle: (() => void) | null = showTitle();
const music = startMusic();
const sounds = startSounds();

const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 15_000;
/** The script of this page. The server knows which one belongs to it. */
const VERSION = new URL(import.meta.url).pathname;
/** Kept for this tab: the character in the world, and the server's page for which this one was reloaded. */
const PLAYING = 'playing';
const RELOADED = 'reloaded-for';

const screen = new AccountScreen((name) => { void begin(name); });
const before = sessionStorage.getItem(PLAYING);
if (before && await screen.owns(before)) void begin(before);
else void screen.show();

async function begin(name: string): Promise<void> {
  status.textContent = 'Connecting…';
  const map = await mapLoading.catch((error: Error) => {
    status.textContent = `The map cannot be loaded: ${error.message}. Reload the page to try again.`;
    return null;
  });
  if (map) play(name, map);
}

function showAccount(message: string): void {
  sessionStorage.removeItem(PLAYING);
  retrying.hidden = true;
  hideChoice();
  hideTitle ??= showTitle();
  music.go('title');
  void screen.show(message);
}

/**
 * Connects and runs the game. Once that has worked, a lost connection is retried until it works again.
 * A choice made for a new character is sent again each time, in case the server crashed before saving it.
 */
function play(name: string, map: WorldMap, failures: number | null = null, choice?: Choice, restarting = false): void {
  let game: Phaser.Game | null = null;
  let scene: WorldScene | null = null;
  let chat: Chat | null = null;
  let denied: ServerMessage & { type: 'denied' } | null = null;
  /** What came before the welcome, such as whom the player muted. */
  const early: ServerMessage[] = [];
  const login = () => ({ type: 'login', name, choice, version: VERSION }) as const;
  const connection = connect(login(), (message) => {
    if (message.type === 'denied') {
      denied = message;
      return;
    }
    if (message.type === 'choose') {
      status.textContent = '';
      retrying.hidden = true;
      askChoice(name, message, (made) => {
        choice = made;
        connection.send(login());
      }, () => {
        connection.close();
        showAccount('');
      });
      return;
    }
    if (message.type !== 'welcome') {
      if (chat && scene) deliver(message, chat, scene);
      else early.push(message);
      return;
    }
    failures = 0;
    restarting = false;
    ({ name } = message);
    sessionStorage.setItem(PLAYING, name);
    sessionStorage.removeItem(RELOADED);
    hideTitle?.();
    hideTitle = null;
    retrying.hidden = true;
    status.textContent = 'Entering the world…';
    bar.hidden = false;
    chat = new Chat(connection.send, (typing) => scene?.setTyping(typing));
    scene = new WorldScene(connection, map, chat, message, music, sounds);
    for (const waiting of early.splice(0)) deliver(waiting, chat, scene);
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      backgroundColor: '#10140f',
      pixelArt: true,
      scale: { mode: Phaser.Scale.RESIZE },
      scene,
    });
    if (import.meta.env.DEV) Object.assign(window, { game }); // for checks in the browser console
  }, (code, reason) => {
    chat?.destroy();
    game?.destroy(true);
    showRestart(null, () => {});
    bar.hidden = true;
    if (code === CLOSE.outdated && sessionStorage.getItem(RELOADED) !== reason) {
      sessionStorage.setItem(RELOADED, reason);
      location.reload();
    } else if (code === CLOSE.outdated) showAccount('There is a newer version of the game, but your browser still shows the old one. Reload the page.');
    else if (denied) {
      showAccount(denied.reason === 'playing' && denied.seconds !== undefined ? `${denied.name} is still in the world for ${denied.seconds} s.` : DENIALS[denied.reason]);
    } else if (code === CLOSE.kicked || code === CLOSE.banned || code === CLOSE.signedOut) showAccount(`${reason}.`.replace(/([.!?])\.$/, '$1'));
    else if (code === CLOSE.replaced || code === CLOSE.invalid) showAccount(`Disconnected: ${reason}.`);
    else if (failures === null) showAccount('The connection failed. Try again in a moment.');
    else retry(name, map, failures, restarting || code === CLOSE.restarting, choice);
  });
  const leave = () => {
    failures = null;
    denied = null;
    connection.close();
    showAccount('');
  };
  stopButton.onclick = leaveButton.onclick = leave;
}

function deliver(message: ServerMessage, chat: Chat, scene: WorldScene): void {
  if (message.type === 'restart') showRestart(message.seconds, (text) => chat.notice(text));
  else if (!chat.receive(message)) scene.receive(message);
}

function retry(name: string, map: WorldMap, failures: number, restarting: boolean, choice?: Choice): void {
  // The random part keeps everyone from coming back in the same instant after a restart.
  const wait = Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures) * (0.75 + Math.random() / 2);
  const what = restarting ? 'The world is restarting. You will return by yourself.' : 'The connection was lost.';
  retrying.hidden = false;
  status.textContent = `${what} Trying again in ${Math.ceil(wait / 1000)} s…`;
  const timer = setTimeout(() => {
    status.textContent = `${what} Reconnecting…`;
    play(name, map, failures + 1, choice, restarting);
  }, wait);
  stopButton.onclick = () => {
    clearTimeout(timer);
    showAccount('');
  };
}
