import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CLOSE, HEARTBEAT_MS, MAX_MESSAGE_BYTES, parseClientMessage, type ClientMessage, type ServerMessage,
} from '../shared/protocol.ts';
import { MAX_MUTES, type Account, type Accounts } from './accounts.ts';
import type { ChatLog } from './chat-log.ts';
import { TICK_MS, type Simulation } from './simulation.ts';
import { Limit, sessionOf, type Web } from './web.ts';

const LOGIN_TIMEOUT_MS = 10_000;
const MESSAGES_PER_SECOND = 20;
const MESSAGE_BURST = 40;
/** A client this far behind is not reading; keeping its messages would exhaust memory. */
const MAX_UNSENT_BYTES = 1024 * 1024;
/** A connection that leaves this many heartbeats in a row unanswered is dead, for example a lost Wi-Fi. */
const MAX_MISSED_HEARTBEATS = 3;
/** Enough for a household with several windows, too few to use up the server from one place. */
const MAX_PER_ADDRESS = 10;
const MAX_PLAYERS = 100;
const HOUR_MS = 60 * 60_000;
const REPORTS_PER_HOUR = 5;
/** No trade begins so shortly before a restart. */
const LAST_TRADE_MS = 60_000;
/** For the browsers to hear that the world restarts. */
const GOODBYE_MS = 500;

export interface ServerOptions {
  web: Web;
  accounts: Pick<Accounts, 'of' | 'mute' | 'unmute' | 'report' | 'moderate'>;
  chatLog?: ChatLog;
  simulation: Simulation;
  heartbeatMs?: number;
  /** How many may play at once. Admins, and characters that are still in the world, always get in. */
  maxPlayers?: number;
  /** How many connections one network may have. */
  maxPerAddress?: number;
  onTick?: (timing: TickTiming) => void;
}

export interface TickTiming {
  /** Time spent simulating and sending. */
  durationMs: number;
  /** How long after its scheduled time the tick began. */
  lateMs: number;
  bytesSent: number;
}

/** Someone who plays a character. */
interface Player {
  socket: WebSocket;
  character: number;
  account: Account;
  session: string;
}

/** Runs the world and connects players to it. */
export function startServer({
  web, accounts, chatLog, simulation, onTick, heartbeatMs = HEARTBEAT_MS, maxPlayers = MAX_PLAYERS, maxPerAddress = MAX_PER_ADDRESS,
}: ServerOptions) {
  const players = new Map<number, Player>();
  const connections = new Map<string, number>();
  const reports = new Limit(REPORTS_PER_HOUR, HOUR_MS);
  /** Counts whatever may have ended sessions. */
  let endings = 0;
  let stopped = false;
  let restart: { at: number; timers: NodeJS.Timeout[] } | null = null;
  const sockets = new WebSocketServer({
    server: web.server, path: '/ws', maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }: { origin: string }) => web.origins.includes(origin),
  });
  const tell = ({ socket }: Player, message: ServerMessage) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify([message]));
  };
  const broadcast = (message: ServerMessage) => { for (const player of players.values()) tell(player, message); };
  const restartMessage = (): ServerMessage => ({ type: 'restart', seconds: restart && Math.max(0, Math.round((restart.at - performance.now()) / 1_000)) });

  /** What only accounts can do: slow, and it may fail without harm. */
  async function moderate(player: Player, message: ClientMessage & { type: 'mute' | 'unmute' | 'report' | 'give' }): Promise<void> {
    const { account, character } = player;
    if (message.type === 'give') {
      const { kind, amount } = message;
      // Asked anew, because someone may have stopped being an admin since the login.
      if (!(await accounts.of(player.session))?.admin) return tell(player, { type: 'outcome', of: 'noCommand' });
      await accounts.moderate({ admin: account.id, action: 'give', account: account.id, detail: `${amount} ${kind}` });
      if (players.get(character) === player) simulation.grant(character, kind, amount);
      return;
    }
    const sendMutes = () => tell(player, { type: 'mutes', names: account.muted.map(({ name }) => name) });
    if (message.type === 'unmute') {
      const found = account.muted.find(({ name }) => name.toLowerCase() === message.name.toLowerCase());
      if (found) {
        await accounts.unmute(account.id, found.account);
        account.muted = account.muted.filter((other) => other !== found);
        simulation.mute(character, found.account, false);
      }
      return sendMutes();
    }
    const other = simulation.find(message.name);
    if (!other || other.account === account.id) return tell(player, { type: 'unknown', name: message.name });
    if (message.type === 'mute') {
      if (other.account === null) return tell(player, { type: 'unknown', name: message.name });
      const muted = { account: other.account, name: other.name };
      if (account.muted.length >= MAX_MUTES) return tell(player, { type: 'outcome', of: 'tooManyMutes' });
      await accounts.mute(account.id, muted.account, muted.name);
      account.muted = [...account.muted.filter((known) => known.account !== muted.account), muted];
      simulation.mute(character, muted.account, true);
      return sendMutes();
    }
    if (!reports.allows(account.id)) return tell(player, { type: 'outcome', of: 'tooManyReports' });
    await chatLog?.write();
    const from = simulation.everyone().find(({ id }) => id === character);
    if (!from) return;
    await accounts.report({ account: account.id, id: character, name: from.name }, other, message.reason);
    tell(player, { type: 'outcome', of: 'reported' });
  }

  sockets.on('connection', (socket, request) => {
    const address = web.addressOf(request);
    const connected = connections.get(address) ?? 0;
    if (connected >= maxPerAddress) {
      socket.on('error', () => {});
      socket.close(CLOSE.invalid, 'Too many connections from your network');
      setTimeout(() => socket.terminate(), GOODBYE_MS);
      return;
    }
    connections.set(address, connected + 1);
    socket.on('close', () => {
      const left = connections.get(address)! - 1;
      if (left > 0) connections.set(address, left);
      else connections.delete(address);
    });
    let id: number | null = null;
    let entering = false;
    let allowance = MESSAGE_BURST;
    let lastMessageAt = performance.now();
    const loginTimer = setTimeout(
      () => socket.close(CLOSE.invalid, 'No login received'), LOGIN_TIMEOUT_MS,
    );

    let missed = 0;
    const heartbeat = setInterval(() => {
      if (missed++ >= MAX_MISSED_HEARTBEATS) {
        socket.terminate();
        return;
      }
      socket.ping(); // browsers answer by themselves, but do not show it to the page
      if (socket.readyState === WebSocket.OPEN) socket.send('[]');
    }, heartbeatMs);
    socket.on('pong', () => { missed = 0; });

    const drop = () => {
      clearTimeout(loginTimer);
      // After a second login this id belongs to the newer connection.
      if (id !== null && players.get(id)?.socket === socket) {
        players.delete(id);
        simulation.disconnect(id);
      }
      id = null;
    };
    const leave = (code: number, reason: string) => {
      drop();
      socket.close(code, reason);
    };
    const refuse = (reason: string) => leave(CLOSE.invalid, reason);
    const enter = async ({ name, choice, version }: ClientMessage & { type: 'login' }) => {
      if (version && web.version && version !== web.version) return leave(CLOSE.outdated, web.version);
      const session = sessionOf(request, web.secure);
      let account: Account | null;
      let before: number;
      do { // again if the session may have ended in the meantime
        before = endings;
        account = session === null ? null : await accounts.of(session);
      } while (before !== endings);
      if (socket.readyState !== WebSocket.OPEN || stopped) return;
      if (!account) return leave(CLOSE.signedOut, 'You are signed out');
      if (account.ban) return leave(CLOSE.banned, 'You are banned');
      const denied = simulation.whyNotEnter(account.id, name) ?? (account.agreed ? null : { reason: 'agree' as const })
        ?? (players.size < maxPlayers || account.admin || simulation.idOf(name) !== null ? null : { reason: 'crowded' as const });
      if (denied) {
        socket.send(JSON.stringify([{ type: 'denied', ...denied } satisfies ServerMessage]));
        return leave(CLOSE.invalid, 'Denied');
      }
      const undecided = simulation.undecided(name, choice);
      if (undecided) {
        socket.send(JSON.stringify([{ type: 'choose', ...undecided } satisfies ServerMessage]));
        return;
      }
      const existing = simulation.idOf(name);
      if (existing !== null) players.get(existing)?.socket.close(CLOSE.replaced, 'This character is played from elsewhere');
      id = simulation.join(name, choice, account.id, account.muted.map((other) => other.account));
      const player = { socket, character: id, account, session: session! };
      players.set(id, player);
      if (account.muted.length > 0) tell(player, { type: 'mutes', names: account.muted.map((other) => other.name) });
      if (restart) tell(player, restartMessage());
    };

    socket.on('error', drop); // ws closes the connection itself, for example on oversized messages
    socket.on('close', () => {
      clearInterval(heartbeat);
      drop();
    });
    socket.on('message', (data, isBinary) => {
      if (socket.readyState !== WebSocket.OPEN || stopped) return;
      const now = performance.now();
      allowance = Math.min(
        MESSAGE_BURST, allowance + ((now - lastMessageAt) / 1000) * MESSAGES_PER_SECOND,
      ) - 1;
      lastMessageAt = now;
      if (allowance < 0) return refuse('Too many messages');

      const message = isBinary ? null : parseClientMessage(data.toString());
      if (!message) return refuse('Invalid message');
      if (message.type === 'login') {
        if (id !== null || entering) return refuse('Already logged in');
        clearTimeout(loginTimer);
        entering = true;
        enter(message).catch((error: unknown) => {
          console.error('A login failed:', error);
          leave(CLOSE.failed, 'The server could not check your account');
        }).finally(() => { entering = false; });
      } else {
        if (id === null) return refuse('Log in first');
        if (message.type === 'say') simulation.say(id, message.text);
        else if (message.type === 'tell') simulation.tell(id, message.text, message.to);
        else if (message.type === 'guildSay') simulation.guildSay(id, message.text);
        else if (message.type === 'guild') simulation.guild(id, message);
        else if (message.type === 'mute' || message.type === 'unmute' || message.type === 'report' || message.type === 'give') {
          const player = players.get(id)!;
          moderate(player, message).catch((error: unknown) => {
            console.error(`${message.type} failed:`, error);
            tell(player, { type: 'outcome', of: 'failed' });
          });
        }
        else if (message.type === 'move') simulation.move(id, message.id, message.amount, message.to);
        else if (message.type === 'open') simulation.open(id, message.id);
        else if (message.type === 'close') simulation.close(id, message.id);
        else if (message.type === 'use') simulation.use(id, message.id, { x: message.x, y: message.y });
        else if (message.type === 'craft') simulation.craft(id, message.kind, { x: message.x, y: message.y }, message.material);
        else if (message.type === 'repair') simulation.repair(id, message.id, { x: message.x, y: message.y }, message.contract);
        else if (message.type === 'recycle') simulation.recycle(id, message.id, { x: message.x, y: message.y });
        else if (message.type === 'buy') simulation.buy(id, message.kind, message.amount);
        else if (message.type === 'sell') simulation.sell(id, message.id, message.amount);
        else if (message.type === 'learn') simulation.learn(id, message.skill, message.to);
        else if (message.type === 'trade' || message.type === 'offer' || message.type === 'offerHouse' || message.type === 'accept'
          || message.type === 'cancel') simulation.trade(id, message);
        else if (message.type === 'lock') simulation.setLock(id, message.what, message.lock);
        else if (message.type === 'stop') simulation.stop(id);
        else if (message.type === 'attack' || message.type === 'ready' || message.type === 'takeAll' || message.type === 'bandage' || message.type === 'cast' || message.type === 'drink' || message.type === 'envenom' || message.type === 'pick' || message.type === 'draw' || message.type === 'look'
          || message.type === 'answer' || message.type === 'healer' || message.type === 'pull' || message.type === 'forester' || message.type === 'agree' || message.type === 'accuse' || message.type === 'hide' || message.type === 'search' || message.type === 'track' || message.type === 'follow'
          || message.type === 'build' || message.type === 'house' || message.type === 'evict' || message.type === 'upkeep' || message.type === 'fix' || message.type === 'turn' || message.type === 'write' || message.type === 'askOrder' || message.type === 'handIn' || message.type === 'demolish' || message.type === 'smash'
          || message.type === 'hire' || message.type === 'let' || message.type === 'rent' || message.type === 'notice' || message.type === 'collectRent' || message.type === 'dress' || message.type === 'dismiss' || message.type === 'stock' || message.type === 'unstock'
          || message.type === 'leaveGold' || message.type === 'collectGold' || message.type === 'purchase') simulation.command(id, message);
        else simulation.step(id, message.direction, message.run, message.epoch);
      }
    });
  });

  const startedAt = performance.now();
  let ticks = 0;
  let timer: NodeJS.Timeout;
  const tick = () => {
    const begunAt = performance.now();
    const lateMs = begunAt - (startedAt + ticks * TICK_MS);
    let bytesSent = 0;
    const batches = new Map<number, ServerMessage[]>();
    for (const { to, message } of simulation.tick(begunAt)) {
      const batch = batches.get(to);
      if (batch) batch.push(message);
      else batches.set(to, [message]);
    }
    for (const [id, batch] of batches) {
      const socket = players.get(id)?.socket;
      if (socket?.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount > MAX_UNSENT_BYTES) {
        socket.terminate();
        continue;
      }
      const text = JSON.stringify(batch);
      bytesSent += Buffer.byteLength(text);
      socket.send(text);
    }
    chatLog?.add(simulation.takeLines());
    onTick?.({ durationMs: performance.now() - begunAt, lateMs, bytesSent });
    // Aim at the schedule rather than the last tick, so timer delays do not add up.
    ticks = Math.max(ticks + 1, Math.floor((performance.now() - startedAt) / TICK_MS));
    timer = setTimeout(tick, Math.max(0, startedAt + ticks * TICK_MS - performance.now()));
  };
  tick();

  return {
    broadcast,
    /** Disconnects an account, or only one session or character of it. Call this after whatever ends sessions is saved. */
    kick({ account, session, character }: { account: number; session?: string; character?: number }, code: number, reason: string): void {
      endings++;
      for (const player of players.values()) {
        if (player.account.id === account && (!session || player.session === session)
          && (character === undefined || player.character === character)) player.socket.close(code, reason);
      }
    },
    /** Counts down in the game and then calls back, unless it is planned anew or cancelled with null. */
    planRestart(seconds: number | null, onZero: () => void): void {
      for (const pending of restart?.timers ?? []) clearTimeout(pending);
      const had = restart !== null;
      restart = null;
      simulation.closing = false;
      if (seconds !== null) {
        const ms = seconds * 1_000;
        restart = {
          at: performance.now() + ms,
          timers: [setTimeout(() => { simulation.closing = true; }, Math.max(0, ms - LAST_TRADE_MS)), setTimeout(onZero, ms)],
        };
      }
      if (had || restart) broadcast(restartMessage());
    },
    get restartsIn(): number | null {
      return (restartMessage() as { seconds: number | null }).seconds;
    },
    /** From here on nothing changes in the world. */
    async close() {
      stopped = true;
      clearTimeout(timer);
      for (const pending of restart?.timers ?? []) clearTimeout(pending);
      const goodbye = [...sockets.clients].map((socket) => new Promise((resolve) => {
        socket.once('close', resolve);
        socket.close(CLOSE.restarting, 'The world is restarting');
      }));
      await Promise.race([Promise.all(goodbye), sleep(GOODBYE_MS)]);
      for (const socket of sockets.clients) socket.terminate();
      await new Promise((resolve) => sockets.close(resolve));
    },
  };
}
export type GameServer = ReturnType<typeof startServer>;
