import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CLOSE, HEARTBEAT_MS, MAX_MESSAGE_BYTES, parseClientMessage, type ServerMessage,
} from '../shared/protocol.ts';
import { TICK_MS, type Simulation } from './simulation.ts';

const LOGIN_TIMEOUT_MS = 10_000;
const MESSAGES_PER_SECOND = 20;
const MESSAGE_BURST = 40;
/** A client this far behind is not reading; keeping its messages would exhaust memory. */
const MAX_UNSENT_BYTES = 1024 * 1024;
/** A connection that leaves this many heartbeats in a row unanswered is dead, for example a lost Wi-Fi. */
const MAX_MISSED_HEARTBEATS = 3;

export interface ServerOptions {
  host: string;
  port: number;
  /** Pages allowed to connect, as they appear in the browser's Origin header. */
  origins: string[];
  /** Lets anyone be anyone by typing a name. Refused unless only this machine can connect. */
  devLogin: boolean;
  simulation: Simulation;
  heartbeatMs?: number;
  onTick?: (timing: TickTiming) => void;
}

export interface TickTiming {
  /** Time spent simulating and sending. */
  durationMs: number;
  /** How long after its scheduled time the tick began. */
  lateMs: number;
  bytesSent: number;
}

export async function startServer({
  host, port, origins, devLogin, simulation, onTick, heartbeatMs = HEARTBEAT_MS,
}: ServerOptions) {
  if (devLogin && host !== '127.0.0.1' && host !== '::1') {
    throw new Error(`The development login has no passwords, so it cannot be used on ${host}`);
  }

  const players = new Map<number, WebSocket>();
  const sockets = new WebSocketServer({
    host, port, path: '/ws', maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }: { origin: string }) => origins.includes(origin),
  });

  sockets.on('connection', (socket) => {
    let id: number | null = null;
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
      if (id !== null && players.get(id) === socket) {
        players.delete(id);
        simulation.disconnect(id);
      }
      id = null;
    };
    const refuse = (reason: string) => {
      drop();
      socket.close(CLOSE.invalid, reason);
    };

    socket.on('error', drop); // ws closes the connection itself, for example on oversized messages
    socket.on('close', () => {
      clearInterval(heartbeat);
      drop();
    });
    socket.on('message', (data, isBinary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      allowance = Math.min(
        MESSAGE_BURST, allowance + ((now - lastMessageAt) / 1000) * MESSAGES_PER_SECOND,
      ) - 1;
      lastMessageAt = now;
      if (allowance < 0) return refuse('Too many messages');

      const message = isBinary ? null : parseClientMessage(data.toString());
      if (!message) return refuse('Invalid message');
      if (message.type === 'login') {
        if (id !== null) return refuse('Already logged in');
        if (!devLogin) return refuse('Login is not available');
        clearTimeout(loginTimer);
        const undecided = message.choice ? null : simulation.undecided(message.name);
        if (undecided) {
          socket.send(JSON.stringify([{ type: 'choose', ...undecided } satisfies ServerMessage]));
          return;
        }
        const existing = simulation.idOf(message.name);
        if (existing !== null) {
          players.get(existing)?.close(CLOSE.replaced, 'This character logged in elsewhere');
        }
        id = simulation.join(message.name, message.choice);
        players.set(id, socket);
      } else {
        if (id === null) return refuse('Log in first');
        if (message.type === 'say') simulation.say(id, message.text);
        else if (message.type === 'move') simulation.move(id, message.id, message.amount, message.to);
        else if (message.type === 'open') simulation.open(id, message.id);
        else if (message.type === 'close') simulation.close(id, message.id);
        else if (message.type === 'use') simulation.use(id, message.id, { x: message.x, y: message.y });
        else if (message.type === 'craft') simulation.craft(id, message.kind, { x: message.x, y: message.y });
        else if (message.type === 'repair') simulation.repair(id, message.id, { x: message.x, y: message.y });
        else if (message.type === 'buy') simulation.buy(id, message.kind, message.amount);
        else if (message.type === 'sell') simulation.sell(id, message.id, message.amount);
        else if (message.type === 'trade' || message.type === 'offer' || message.type === 'accept'
          || message.type === 'cancel') simulation.trade(id, message);
        else if (message.type === 'stop') simulation.stop(id);
        else if (message.type === 'attack' || message.type === 'takeAll' || message.type === 'bandage'
          || message.type === 'answer' || message.type === 'healer') simulation.command(id, message);
        else simulation.step(id, message.direction, message.run, message.epoch);
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    sockets.once('listening', resolve);
    sockets.once('error', reject);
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
      const socket = players.get(id);
      if (socket?.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount > MAX_UNSENT_BYTES) {
        socket.terminate();
        continue;
      }
      const text = JSON.stringify(batch);
      bytesSent += Buffer.byteLength(text);
      socket.send(text);
    }
    onTick?.({ durationMs: performance.now() - begunAt, lateMs, bytesSent });
    // Aim at the schedule rather than the last tick, so timer delays do not add up.
    ticks = Math.max(ticks + 1, Math.floor((performance.now() - startedAt) / TICK_MS));
    timer = setTimeout(tick, startedAt + ticks * TICK_MS - performance.now());
  };
  tick();

  return {
    port: (sockets.address() as AddressInfo).port,
    async close() {
      clearTimeout(timer);
      for (const socket of sockets.clients) socket.terminate();
      await new Promise((resolve) => sockets.close(resolve));
    },
  };
}
