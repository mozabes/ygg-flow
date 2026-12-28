/**
 * The engine runs in a worker, and the page has what only a page can have. Each side calls the functions of the other
 * by name over this.
 */

/** Functions by their names. */
type Does = object;
type Call<T> = T extends (...args: infer A) => infer R ? { args: A; gives: Awaited<R> } : never;
export interface Port {
  postMessage(message: unknown, transfer: Transferable[]): void;
  onmessage: ((it: MessageEvent) => void) | null;
}
type Message =
  | { what: string; args: unknown[]; ask?: number }
  | {
      answer: number;
      it?: unknown;
      problem?: { name: string; message: string };
    };

/** What can only be on one side. A list of numbers is copied, and its bare `ArrayBuffer` moves over. */
const MOVES = new Set(['MessagePort', 'OffscreenCanvas', 'VideoFrame', 'ImageBitmap', 'ArrayBuffer']);
/** By their names, as what comes from another window isn't an `instanceof` of a class in this one. */
const kindOf = (it: unknown) => Object.prototype.toString.call(it).slice(8, -1);
const moving = (all: unknown): Transferable[] =>
  (Array.isArray(all) ? all : [all]).flatMap((it) =>
    MOVES.has(kindOf(it)) ? [it as Transferable] : Array.isArray(it) ? moving(it) : [],
  );

export class Link<Theirs extends Does> {
  private asked = new Map<number, { done(it: unknown): void; fail(error: Error): void }>();
  private count = 0;

  /** `mine` is what the other side can call. */
  constructor(
    private readonly port: Port,
    mine: Does,
  ) {
    port.onmessage = ({ data }: MessageEvent<Message>) => {
      if ('answer' in data) {
        const waiting = this.asked.get(data.answer);
        this.asked.delete(data.answer);
        if (data.problem) waiting?.fail(Object.assign(new Error(data.problem.message), { name: data.problem.name }));
        else waiting?.done(data.it);
        return;
      }
      const does = () => (mine as Record<string, (...args: unknown[]) => unknown>)[data.what](...data.args);
      if (data.ask === undefined) return void does();
      const answer = data.ask;
      void (async () => does())().then(
        (it) => port.postMessage({ answer, it }, moving(it)),
        (error: Error) =>
          port.postMessage(
            {
              answer,
              problem: { name: error.name, message: error.message ?? String(error) },
            },
            [],
          ),
      );
    };
  }

  /** Calls a function of the other side. */
  tell<K extends keyof Theirs & string>(what: K, ...args: Call<Theirs[K]>['args']) {
    this.port.postMessage({ what, args }, moving(args));
  }
  /** Calls one, and waits for what it gives. */
  ask<K extends keyof Theirs & string>(what: K, ...args: Call<Theirs[K]>['args']): Promise<Call<Theirs[K]>['gives']> {
    const ask = ++this.count;
    return new Promise((done, fail) => {
      this.asked.set(ask, { done: done as (it: unknown) => void, fail });
      this.port.postMessage({ what, args, ask }, moving(args));
    });
  }
}
