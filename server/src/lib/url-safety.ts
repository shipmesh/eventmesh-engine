import { promises as dns } from "node:dns";
import { isIP } from "node:net";

/**
 * SSRF protection for user-supplied outbound URLs (webhooks, etc).
 *
 * Blocks:
 *  - non-http(s) schemes (file://, gopher://, etc.)
 *  - literal loopback/private/link-local/broadcast IPs in the URL
 *  - hostnames that resolve (via DNS) to any of the above ranges
 *
 * The sync checks (`isSafeWebhookUrl`) run during request validation so we
 * reject obviously bad URLs early. The async check (`assertResolvesToPublicIp`)
 * runs right before dispatching the request to defeat DNS rebinding, where a
 * hostname resolves to a public IP at validation time and an internal IP at
 * delivery time.
 */

// IPv4 ranges that are not safe to POST arbitrary user-controlled traffic to.
// Source: RFC 1918, RFC 5735, RFC 3927, AWS/GCP IMDS documentation.
const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
	["0.0.0.0", 8], // "this" network
	["10.0.0.0", 8], // RFC 1918
	["100.64.0.0", 10], // CGNAT
	["127.0.0.0", 8], // loopback
	["169.254.0.0", 16], // link-local (incl. 169.254.169.254 IMDS)
	["172.16.0.0", 12], // RFC 1918
	["192.0.0.0", 24], // IETF assignments
	["192.0.2.0", 24], // TEST-NET-1
	["192.168.0.0", 16], // RFC 1918
	["198.18.0.0", 15], // benchmarking
	["198.51.100.0", 24], // TEST-NET-2
	["203.0.113.0", 24], // TEST-NET-3
	["224.0.0.0", 4], // multicast
	["240.0.0.0", 4], // reserved
	["255.255.255.255", 32], // broadcast
];

function ipv4ToUint32(ip: string): number | null {
	const parts = ip.split(".");
	if (parts.length !== 4) return null;
	let result = 0;
	for (const part of parts) {
		const n = Number(part);
		if (!Number.isInteger(n) || n < 0 || n > 255) return null;
		result = (result << 8) + n;
	}
	return result >>> 0;
}

function isBlockedIpv4(ip: string): boolean {
	const ipInt = ipv4ToUint32(ip);
	if (ipInt === null) return false;
	for (const [cidrIp, bits] of BLOCKED_IPV4_CIDRS) {
		const cidrInt = ipv4ToUint32(cidrIp);
		if (cidrInt === null) continue;
		const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
		if ((ipInt & mask) === (cidrInt & mask)) return true;
	}
	return false;
}

function isBlockedIpv6(ip: string): boolean {
	const lower = ip.toLowerCase();
	// ::1 loopback, :: unspecified
	if (lower === "::1" || lower === "::") return true;
	// fe80::/10 link-local, fc00::/7 unique local, ff00::/8 multicast
	if (/^fe[89ab]/.test(lower)) return true;
	if (/^f[cd]/.test(lower)) return true;
	if (lower.startsWith("ff")) return true;
	// IPv4-mapped (::ffff:a.b.c.d) — check the embedded IPv4
	const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
	if (mapped && mapped[1]) return isBlockedIpv4(mapped[1]);
	return false;
}

export function isBlockedIp(ip: string): boolean {
	const family = isIP(ip);
	if (family === 4) return isBlockedIpv4(ip);
	if (family === 6) return isBlockedIpv6(ip);
	return false;
}

/**
 * Syntactic pre-flight check for a user-supplied URL. Run at schema-validation
 * time. Does NOT perform DNS resolution — that happens at delivery time to
 * defeat rebinding.
 */
export function isSafeWebhookUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return false;
	const host = url.hostname;
	if (!host) return false;
	// Reject the handful of hostnames commonly used to reach local services.
	const lower = host.toLowerCase();
	if (
		lower === "localhost" ||
		lower === "ip6-localhost" ||
		lower.endsWith(".localhost") ||
		lower.endsWith(".local") ||
		lower === "metadata" ||
		lower === "metadata.google.internal"
	) {
		return false;
	}
	// URL hostnames for literal IPs come back bracketed ([::1]) for IPv6.
	const hostForIp =
		lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
	if (isIP(hostForIp) && isBlockedIp(hostForIp)) return false;
	return true;
}

export class BlockedDestinationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "BlockedDestinationError";
	}
}

/**
 * Resolve the URL's hostname and throw if any resolved address is in a blocked
 * range. Call this immediately before dispatching the outbound request.
 */
export async function assertResolvesToPublicIp(raw: string): Promise<void> {
	if (!isSafeWebhookUrl(raw)) {
		throw new BlockedDestinationError(`Blocked webhook destination: ${raw}`);
	}
	const url = new URL(raw);
	const host =
		url.hostname.startsWith("[") && url.hostname.endsWith("]")
			? url.hostname.slice(1, -1)
			: url.hostname;

	// If the URL is already a literal IP, the sync check above already cleared it.
	if (isIP(host)) return;

	const results = await dns.lookup(host, { all: true, verbatim: true });
	for (const r of results) {
		if (isBlockedIp(r.address)) {
			throw new BlockedDestinationError(
				`Webhook hostname ${host} resolves to blocked address ${r.address}`,
			);
		}
	}
}
