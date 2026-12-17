import type { RecceFix, RecceSession } from "./types";

// Every recorder mutation uses this queue, including marker edits and pausing.
// A failed write remains visible to flush() so export cannot claim completeness.
export class RecceWriteQueue {
  private tail: Promise<void> = Promise.resolve();
  private failure?: unknown;

  constructor(private readonly persist: (session: RecceSession, fix?: RecceFix) => Promise<void>) {}

  write(session: RecceSession, fix?: RecceFix) {
    const pending = this.tail.then(() => this.persist(session, fix));
    this.tail = pending.catch((reason) => { this.failure = reason; });
    return pending;
  }

  async flush() {
    await this.tail;
    if (this.failure) throw this.failure;
  }
}
