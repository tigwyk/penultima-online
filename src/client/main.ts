import Phaser from 'phaser';
import { CLOSE } from '../shared/protocol.ts';
import type { WorldMap } from '../shared/world-map.ts';
import { Chat } from './chat.ts';
import { connect } from './connection.ts';
import { loadMap } from './load-map.ts';
import { showTitle } from './title.ts';
import { WorldScene } from './world-scene.ts';

const mapLoading = loadMap();
mapLoading.catch(() => {}); // reported when someone tries to log in

const form = document.querySelector<HTMLFormElement>('#login')!;
const nameBox = document.querySelector<HTMLInputElement>('#name')!;
const status = document.querySelector<HTMLElement>('#status')!;
const help = document.querySelector<HTMLElement>('#help')!;

const retrying = document.querySelector<HTMLElement>('#retrying')!;
const stopButton = document.querySelector<HTMLButtonElement>('#stop')!;

let hideTitle: (() => void) | null = showTitle();

const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 15_000;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  form.hidden = true;
  status.textContent = 'Connecting…';
  const map = await mapLoading.catch((error: Error) => {
    status.textContent = `The map cannot be loaded: ${error.message}. Reload the page to try again.`;
    return null;
  });
  if (map) play(nameBox.value, map);
});

function showLogin(message: string): void {
  retrying.hidden = true;
  form.hidden = false;
  hideTitle ??= showTitle();
  status.textContent = message;
}

/** Connects and runs the game. Once that has worked, a lost connection is retried until it works again. */
function play(name: string, map: WorldMap, failures: number | null = null): void {
  let game: Phaser.Game | null = null;
  let scene: WorldScene | null = null;
  let chat: Chat | null = null;
  const connection = connect(name, (message) => {
    if (message.type !== 'welcome') {
      scene?.receive(message);
      return;
    }
    failures = 0;
    hideTitle?.();
    hideTitle = null;
    retrying.hidden = true;
    status.textContent = '';
    help.hidden = false;
    chat = new Chat(
      (text) => connection.send({ type: 'say', text }),
      (typing) => scene?.setTyping(typing),
    );
    scene = new WorldScene(connection, map, chat, message);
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
    help.hidden = true;
    if (code === CLOSE.replaced || code === CLOSE.invalid) {
      showLogin(`Disconnected: ${reason}.`);
    } else if (failures === null) {
      showLogin('Cannot reach the server. Is it running?');
    } else {
      retry(name, map, failures);
    }
  });
  stopButton.onclick = () => {
    failures = null;
    connection.close();
    showLogin('');
  };
}

function retry(name: string, map: WorldMap, failures: number): void {
  // The random part keeps everyone from coming back in the same instant after a restart.
  const wait = Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures) * (0.75 + Math.random() / 2);
  retrying.hidden = false;
  status.textContent = `The connection was lost. Trying again in ${Math.ceil(wait / 1000)} s…`;
  const timer = setTimeout(() => {
    status.textContent = 'The connection was lost. Reconnecting…';
    play(name, map, failures + 1);
  }, wait);
  stopButton.onclick = () => {
    clearTimeout(timer);
    showLogin('');
  };
}
