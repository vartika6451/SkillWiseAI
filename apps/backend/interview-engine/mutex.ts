/**
 * Runs tasks with the same key one at a time, in call order. Prevents two requests for the
 * same interview from generating two questions. This is per process; the database unique
 * constraint on (interviewId, sequence) protects against multiple server instances.
 */
export class KeyedMutex {
    private tails = new Map<string, Promise<unknown>>();

    async run<T>(key: string, task: () => Promise<T>): Promise<T> {
        const previous = this.tails.get(key) ?? Promise.resolve();
        const result = previous.then(task, task);
        const tail = result.catch(() => undefined);
        this.tails.set(key, tail);
        try {
            return await result;
        } finally {
            if (this.tails.get(key) === tail) this.tails.delete(key);
        }
    }
}
