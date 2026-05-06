import { describe, expect, it } from "bun:test";
import { RingBuffer } from "../ring-buffer";

describe("RingBuffer", () => {
	it("returns latest entry", () => {
		const buf = new RingBuffer<number>(60_000);
		buf.push(1000, 1);
		buf.push(2000, 2);
		buf.push(3000, 3);
		expect(buf.latest()).toEqual({ ts: 3000, data: 3 });
	});

	it("evicts entries older than maxAgeMs from the latest push", () => {
		const buf = new RingBuffer<number>(1000);
		buf.push(1000, 1);
		buf.push(1500, 2);
		buf.push(2500, 3); // cutoff = 1500, so ts=1000 is evicted
		expect(buf.size()).toBe(2);
		expect(buf.closestBefore(1000)).toBeNull();
		expect(buf.latest()?.data).toBe(3);
	});

	it("closestBefore returns the latest entry at or before target", () => {
		const buf = new RingBuffer<string>(60_000);
		buf.push(1000, "a");
		buf.push(3000, "b");
		buf.push(5000, "c");
		expect(buf.closestBefore(500)).toBeNull();
		expect(buf.closestBefore(1000)?.data).toBe("a");
		expect(buf.closestBefore(2000)?.data).toBe("a");
		expect(buf.closestBefore(3000)?.data).toBe("b");
		expect(buf.closestBefore(4000)?.data).toBe("b");
		expect(buf.closestBefore(10_000)?.data).toBe("c");
	});

	it("oldest returns the earliest entry, or null when empty", () => {
		const buf = new RingBuffer<string>(60_000);
		expect(buf.oldest()).toBeNull();
		buf.push(1000, "a");
		buf.push(3000, "b");
		buf.push(5000, "c");
		expect(buf.oldest()).toEqual({ ts: 1000, data: "a" });
	});

	it("clear empties the buffer", () => {
		const buf = new RingBuffer<number>(60_000);
		buf.push(1000, 1);
		buf.push(2000, 2);
		buf.clear();
		expect(buf.size()).toBe(0);
		expect(buf.latest()).toBeNull();
	});
});
