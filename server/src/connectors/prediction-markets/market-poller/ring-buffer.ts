export interface BufferEntry<T> {
	ts: number;
	data: T;
}

export class RingBuffer<T> {
	private entries: BufferEntry<T>[] = [];

	constructor(private readonly maxAgeMs: number) {}

	push(ts: number, data: T): void {
		this.entries.push({ ts, data });
		const cutoff = ts - this.maxAgeMs;
		while (this.entries.length > 0) {
			const head = this.entries[0];
			if (!head || head.ts >= cutoff) break;
			this.entries.shift();
		}
	}

	/** Returns the latest entry whose timestamp is at or before `targetTs`. */
	closestBefore(targetTs: number): BufferEntry<T> | null {
		let result: BufferEntry<T> | null = null;
		for (const e of this.entries) {
			if (e.ts <= targetTs) result = e;
			else break;
		}
		return result;
	}

	latest(): BufferEntry<T> | null {
		return this.entries[this.entries.length - 1] ?? null;
	}

	oldest(): BufferEntry<T> | null {
		return this.entries[0] ?? null;
	}

	size(): number {
		return this.entries.length;
	}

	clear(): void {
		this.entries = [];
	}
}
