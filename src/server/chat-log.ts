import type { Accounts, ChatLine } from './accounts.ts';

const WRITE_EVERY_MS = 2_000;
/** Of lines waiting for a database that does not answer. Older ones are lost beyond that. */
const MAX_WAITING = 10_000;

/** Writes what is said in batches, so that the world never waits for it. */
export class ChatLog {
  private readonly accounts: Pick<Accounts, 'log'>;
  private waiting: (ChatLine & { time: number })[] = [];
  private writing: Promise<void> = Promise.resolve();
  private readonly timer = setInterval(() => { void this.write(); }, WRITE_EVERY_MS);

  constructor(accounts: Pick<Accounts, 'log'>) {
    this.accounts = accounts;
  }

  add(lines: ChatLine[]): void {
    const time = Date.now();
    for (const line of lines) this.waiting.push({ ...line, time });
    if (this.waiting.length > MAX_WAITING) this.waiting.splice(0, this.waiting.length - MAX_WAITING);
  }

  /** Writes everything said so far. Never fails; what could not be written waits for the next time. */
  write(): Promise<void> {
    return this.writing = this.writing.then(async () => {
      const lines = this.waiting;
      if (lines.length === 0) return;
      this.waiting = [];
      try {
        await this.accounts.log(lines);
      } catch (error) {
        console.error(`${lines.length} lines of chat could not be logged yet:`, (error as Error).message);
        this.waiting = [...lines, ...this.waiting].slice(-MAX_WAITING);
      }
    });
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    await this.write();
  }
}
