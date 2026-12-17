import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const PRIVATE_RANGES = new BlockList();
PRIVATE_RANGES.addSubnet('0.0.0.0', 8, 'ipv4');
PRIVATE_RANGES.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE_RANGES.addSubnet('100.64.0.0', 10, 'ipv4');
PRIVATE_RANGES.addSubnet('127.0.0.0', 8, 'ipv4');
PRIVATE_RANGES.addSubnet('169.254.0.0', 16, 'ipv4');
PRIVATE_RANGES.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE_RANGES.addSubnet('192.0.0.0', 24, 'ipv4');
PRIVATE_RANGES.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE_RANGES.addSubnet('198.18.0.0', 15, 'ipv4');
PRIVATE_RANGES.addSubnet('224.0.0.0', 4, 'ipv4');
PRIVATE_RANGES.addSubnet('240.0.0.0', 4, 'ipv4');
PRIVATE_RANGES.addAddress('::', 'ipv6');
PRIVATE_RANGES.addAddress('::1', 'ipv6');
PRIVATE_RANGES.addSubnet('fc00::', 7, 'ipv6');
PRIVATE_RANGES.addSubnet('fe80::', 10, 'ipv6');
PRIVATE_RANGES.addSubnet('ff00::', 8, 'ipv6');

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<ReadonlyArray<{ readonly address: string; readonly family: number }>>;

export function isPrivateIpAddress(rawAddress: string): boolean {
  const cleaned = rawAddress.replace(/^\[|\]$/g, '').split('%', 1)[0]?.trim() ?? '';
  if (!cleaned) return true;
  if (cleaned.toLowerCase().startsWith('::ffff:')) {
    const mapped = cleaned.slice('::ffff:'.length);
    if (isIP(mapped) === 4) {
      return PRIVATE_RANGES.check(mapped, 'ipv4');
    }
    return true;
  }
  const family = isIP(cleaned);
  if (family === 4) return PRIVATE_RANGES.check(cleaned, 'ipv4');
  if (family === 6) return PRIVATE_RANGES.check(cleaned, 'ipv6');
  return true;
}

export async function assertPublicHostname(
  hostname: string,
  lookupFn: DnsLookupFn = (h, opts) => dnsLookup(h, opts),
): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').trim().toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error(`Blocked non-public host: ${host || '(empty)'}`);
  }
  if (isIP(host) !== 0) {
    if (isPrivateIpAddress(host)) {
      throw new Error(`Blocked private IP address: ${host}`);
    }
    return;
  }
  const records = await lookupFn(host, { all: true });
  if (records.length === 0) {
    throw new Error(`DNS returned no records for ${host}`);
  }
  for (const rec of records) {
    if (isPrivateIpAddress(rec.address)) {
      throw new Error(`Blocked host ${host} resolving to private address ${rec.address}`);
    }
  }
}

export function createDnsSafeFetch(
  baseFetch: typeof fetch = globalThis.fetch,
  lookupFn: DnsLookupFn = (h, opts) => dnsLookup(h, opts),
): typeof fetch {
  return async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported feed protocol: ${parsed.protocol}`);
    }
    await assertPublicHostname(parsed.hostname, lookupFn);
    return baseFetch(input, { ...init, redirect: 'manual' });
  };
}
