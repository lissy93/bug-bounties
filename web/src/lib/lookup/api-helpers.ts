import net from "node:net";
import { ALL, OPTIONS, cacheFor, error, json as jsonResponse } from "@lib/api";
import { checkRateLimit } from "./rate-limit";

export { ALL, OPTIONS, error };

export const json = (body: unknown) => jsonResponse(body, 200, cacheFor(86400));

const env = import.meta.env as unknown as Record<string, string | undefined>;
// Only set when behind a proxy that overwrites this header and can't be bypassed
const IP_HEADER = env.CLIENT_IP_HEADER || process.env.CLIENT_IP_HEADER;

// https://www.cloudflare.com/ips/
const CLOUDFLARE = new net.BlockList();
for (const cidr of [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
]) {
  const [ip, bits] = cidr.split("/");
  CLOUDFLARE.addSubnet(ip, Number(bits), net.isIPv6(ip) ? "ipv6" : "ipv4");
}

const viaCloudflare = (ip: string) => {
  const v = net.isIP(ip);
  return v > 0 && CLOUDFLARE.check(ip, v === 6 ? "ipv6" : "ipv4");
};

// The origin is reachable directly, so cf-connecting-ip is only real when Cloudflare is the peer
function getClientIp(request: Request, peer: string): string {
  if (IP_HEADER) return request.headers.get(IP_HEADER) || peer;
  if (viaCloudflare(peer))
    return request.headers.get("cf-connecting-ip") || peer;
  return peer;
}

export function enforceRateLimit(
  request: Request,
  clientAddress: string,
  scope = "",
): Response | null {
  const ip = getClientIp(request, clientAddress) || "unknown";
  const limit = checkRateLimit(scope + ip);
  if (!limit.ok) {
    return error(429, limit.message, {
      "Retry-After": String(limit.retryAfter),
    });
  }
  return null;
}
