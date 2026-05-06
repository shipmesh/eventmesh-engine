import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { hostname, userInfo, platform, arch, cpus } from "node:os";
import { readFileSync } from "node:fs";

function getMachineId(): string {
	const plat = platform();
	try {
		if (plat === "linux") {
			return readFileSync("/etc/machine-id", "utf-8").trim();
		}
		if (plat === "darwin") {
			const out = execSync(
				"ioreg -rd1 -c IOPlatformExpertDevice | grep IOPlatformUUID",
				{ encoding: "utf-8", timeout: 5000 },
			);
			const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
			if (match?.[1]) return match[1];
		}
	} catch {
		// fallback below
	}
	return `${hostname()}-${userInfo().username}`;
}

export function getFingerprint(): string {
	const parts = [
		hostname(),
		userInfo().username,
		platform(),
		arch(),
		cpus()[0]?.model ?? "",
		getMachineId(),
	];
	return createHash("sha256").update(parts.join("|")).digest("hex");
}
