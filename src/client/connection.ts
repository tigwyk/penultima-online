import { HEARTBEAT_MS, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';

export interface Connection {
  send(message: ClientMessage): void;
  /** Ends the connection. `onClose` is called at once, with code 0. */
  close(): void;
}

/** Silence for this long means that the connection is dead, even if the browser has not noticed. */
const SILENCE_MS = 4 * HEARTBEAT_MS;

/** Connects, logs in and passes on everything the server says. */
export function connect(
  login: ClientMessage & { type: 'login' },
  onMessage: (message: ServerMessage) => void,
  onClose: (code: number, reason: string) => void,
): Connection {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${scheme}://${location.host}/ws`);
  const send = (message: ClientMessage) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  let silence: ReturnType<typeof setTimeout>;
  const listen = () => {
    clearTimeout(silence);
    silence = setTimeout(close, SILENCE_MS);
  };
  let ended = false;
  const end = (code: number, reason: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(silence);
    onClose(code, reason);
  };
  const close = () => {
    socket.close(); // on a dead connection its own close event can take a minute
    end(0, '');
  };
  listen();
  socket.addEventListener('open', () => send(login));
  socket.addEventListener('message', (event) => {
    if (ended) return;
    listen();
    for (const message of JSON.parse(event.data) as ServerMessage[]) onMessage(message);
  });
  socket.addEventListener('close', (event) => end(event.code, event.reason));
  return { send, close };
}
