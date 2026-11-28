import { WebIntelError } from "../contracts/errors.js";
import type { JobQueueItem, JobQueuePort } from "../contracts/ports.js";

interface QueuedEntry<TInput, TResult> {
  item: JobQueueItem<TInput, TResult>;
  resolve: (value: TResult) => void;
  reject: (reason: unknown) => void;
  enqueuedOrder: number;
}

/**
 * Bounded, priority-aware in-memory JobQueuePort supporting cancellation and graceful drain.
 */
export class InMemoryBoundedQueue<TInput, TResult> implements JobQueuePort<TInput, TResult> {
  private readonly concurrency: number;
  private readonly maxQueueSize: number;
  private readonly queue: Array<QueuedEntry<TInput, TResult>> = [];
  private readonly activePromises = new Set<Promise<void>>();
  private sequence = 0;

  constructor(concurrency: number, maxQueueSize = 1000) {
    this.concurrency = Math.max(1, concurrency);
    this.maxQueueSize = Math.max(1, maxQueueSize);
  }

  size(): number {
    return this.queue.length;
  }

  activeCount(): number {
    return this.activePromises.size;
  }

  enqueue(item: JobQueueItem<TInput, TResult>): Promise<TResult> {
    if (item.signal?.aborted) {
      return Promise.reject(
        new WebIntelError({
          code: "JOB_CANCELLED",
          origin: "engine",
          message: `Job "${item.id}" was cancelled before enqueue`,
        }),
      );
    }

    if (this.queue.length >= this.maxQueueSize) {
      return Promise.reject(
        new WebIntelError({
          code: "JOB_TIMEOUT",
          origin: "engine",
          message: `Job queue is full (max ${this.maxQueueSize})`,
        }),
      );
    }

    return new Promise<TResult>((resolve, reject) => {
      const entry: QueuedEntry<TInput, TResult> = {
        item,
        resolve,
        reject,
        enqueuedOrder: this.sequence++,
      };

      const onAbort = () => {
        const idx = this.queue.indexOf(entry);
        if (idx >= 0) {
          this.queue.splice(idx, 1);
          reject(
            new WebIntelError({
              code: "JOB_CANCELLED",
              origin: "engine",
              message: `Job "${item.id}" cancelled while queued`,
            }),
          );
        }
      };

      item.signal?.addEventListener("abort", onAbort, { once: true });

      this.queue.push(entry);
      this.queue.sort((a, b) => b.item.priority - a.item.priority || a.enqueuedOrder - b.enqueuedOrder);
      this.pump();
    });
  }

  private pump(): void {
    while (this.activePromises.size < this.concurrency && this.queue.length > 0) {
      const next = this.queue.shift()!;
      const controller = new AbortController();

      const forwardAbort = () => controller.abort();
      next.item.signal?.addEventListener("abort", forwardAbort, { once: true });

      const task = (async () => {
        try {
          const result = await next.item.run(controller.signal);
          next.resolve(result);
        } catch (err) {
          next.reject(err);
        } finally {
          next.item.signal?.removeEventListener("abort", forwardAbort);
        }
      })();

      const tracked = task.finally(() => {
        this.activePromises.delete(tracked);
        this.pump();
      });

      this.activePromises.add(tracked);
    }
  }

  async drain(): Promise<void> {
    while (this.activePromises.size > 0 || this.queue.length > 0) {
      await Promise.allSettled(Array.from(this.activePromises));
    }
  }
}
