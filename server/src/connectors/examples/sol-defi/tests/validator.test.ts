import { describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import { solDefiValidator } from "../validator";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

describe("solDefiValidator", () => {
	it("passes with a valid filter (baseToken + quoteToken)", async () => {
		await expect(
			solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: USDC_MINT,
				eventTypes: ["swap"],
			}),
		).resolves.toBeUndefined();
	});

	it("passes with valid filter and multiple event types", async () => {
		await expect(
			solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: USDC_MINT,
				eventTypes: ["swap", "liquidity_add", "liquidity_remove"],
			}),
		).resolves.toBeUndefined();
	});

	it("passes with no eventTypes (optional)", async () => {
		await expect(
			solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: USDC_MINT,
			}),
		).resolves.toBeUndefined();
	});

	it("rejects missing baseToken", async () => {
		try {
			await solDefiValidator.validateFilter({
				quoteToken: USDC_MINT,
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("baseToken");
		}
	});

	it("rejects missing quoteToken", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("quoteToken");
		}
	});

	it("rejects same baseToken and quoteToken", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: SOL_MINT,
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("different");
		}
	});

	it("rejects invalid base58 baseToken", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: "not-a-valid-base58!!!",
				quoteToken: USDC_MINT,
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("baseToken");
		}
	});

	it("rejects too-short baseToken", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: "abc123",
				quoteToken: USDC_MINT,
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
		}
	});

	it("rejects invalid eventType", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: USDC_MINT,
				eventTypes: ["invalid_type"],
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("Invalid event type");
		}
	});

	it("rejects non-array eventTypes", async () => {
		try {
			await solDefiValidator.validateFilter({
				baseToken: SOL_MINT,
				quoteToken: USDC_MINT,
				eventTypes: "swap",
			});
			expect(true).toBe(false);
		} catch (err) {
			expect(err).toBeInstanceOf(HTTPException);
			expect((err as HTTPException).status).toBe(422);
			expect((err as HTTPException).message).toContain("must be an array");
		}
	});
});
