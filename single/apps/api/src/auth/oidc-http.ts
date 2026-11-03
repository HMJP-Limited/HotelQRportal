import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP, BlockList } from 'node:net';
import { request } from 'node:https';
import { correlationHeaders } from '../telemetry/correlation.js';

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix, 'ipv4');
blocked.addSubnet('::', 128, 'ipv6');
blocked.addSubnet('::1', 128, 'ipv6');
blocked.addSubnet('fc00::', 7, 'ipv6');
blocked.addSubnet('fe80::', 10, 'ipv6');
blocked.addSubnet('ff00::', 8, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');
export function isPublicOidcAddress(address: string, family: number) {
  // BlockList normalizes IPv4 to mapped IPv6 internally. Blocking the entire
  // mapped subnet would inadvertently reject every ordinary IPv4 address.
  return !blocked.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export function oidcUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BadRequestException('Enter a valid HTTPS provider URL');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== '443') ||
    isIP(url.hostname.replace(/^\[|\]$/g, ''))
  )
    throw new BadRequestException('Provider endpoints must use public HTTPS hostnames on port 443');
  return url;
}

/** Resolve once, reject private networks, and pin the verified address for the TLS request. */
export async function oidcFetch(value: string, init: RequestInit = {}): Promise<Response> {
  const url = oidcUrl(value);
  const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
  if (
    !addresses.length ||
    addresses.some(({ address, family }) => !isPublicOidcAddress(address, family))
  )
    throw new BadGatewayException(
      'Identity provider hostname does not resolve to a public address',
    );
  const target = addresses.find(({ family }) => family === 4) ?? addresses[0]!;
  return new Promise((resolve, reject) => {
    const headers = Object.fromEntries(new Headers(correlationHeaders(init.headers)));
    if (init.body && !headers['content-length'])
      headers['content-length'] = String(Buffer.byteLength(String(init.body)));
    const req = request(
      url,
      {
        method: init.method ?? 'GET',
        headers,
        lookup: ((
          _hostname: string,
          options: { all?: boolean },
          callback: (...args: unknown[]) => void,
        ) =>
          options.all
            ? callback(null, [target])
            : callback(null, target.address, target.family)) as never,
        timeout: 10_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 1_048_576) {
            res.destroy();
            reject(new BadGatewayException('Identity provider response is too large'));
          } else chunks.push(chunk);
        });
        res.on('error', () => reject(new BadGatewayException('Identity provider response failed')));
        res.on('end', () =>
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 502,
              headers: {
                'content-type': String(res.headers['content-type'] ?? 'application/json'),
              },
            }),
          ),
        );
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => reject(new BadGatewayException('Identity provider connection failed')));
    if (init.body) req.write(String(init.body));
    req.end();
  });
}
