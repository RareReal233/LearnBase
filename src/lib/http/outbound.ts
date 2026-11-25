/**
 * 出站地址安全校验（防 SSRF）。
 *
 * 背景：Base URL 由用户填写，服务端会向该地址发起请求。若不校验，恶意配置
 * 或 DNS 解析结果可以把请求指向云厂商元数据服务（169.254.169.254 等）或链路本地
 * 地址，从而读取实例凭据等敏感信息。
 *
 * 策略（本地工具场景）：
 * - 允许：公网地址、回环地址（localhost / 127.0.0.1 / ::1，供 Ollama 等本地模型）、
 *   RFC1918 私网（供局域网内自建模型服务）；
 * - 拒绝：云元数据主机名与地址、IPv4 链路本地 169.254.0.0/16、0.0.0.0/8、
 *   IPv6 链路本地 fe80::/10、IPv6 元数据 fd00:ec2::254、组播与未指定地址；
 * - 域名会做 DNS 解析，只要有任一解析结果命中拒绝列表就阻断（防 DNS rebinding）。
 *
 * 注意：本策略不是完整的内网隔离，私网地址仍可访问（错设在用户自身可控范围内）。
 */

import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.google.com',
  'metadata',
  'instance-data',
]);

const BLOCKED_EXACT_IPS = new Set([
  '0.0.0.0',
  '100.100.100.200', // 阿里云 ECS 元数据服务
  '255.255.255.255',
  '::',
  'fd00:ec2::254', // AWS IPv6 元数据服务
]);

export function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function normalizeIp(ip: string): string {
  const lower = ip.toLowerCase();
  // IPv4-mapped IPv6：URL 解析后常见形态为 ::ffff:a9fe:a9fe（十六进制）。
  if (lower.startsWith('::ffff:')) {
    const rest = lower.slice('::ffff:'.length);
    if (net.isIPv4(rest)) return rest;

    const groups = rest.split(':');
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const high = Number.parseInt(groups[0], 16);
      const low = Number.parseInt(groups[1], 16);
      return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
    }
  }
  return lower;
}

/** 是否为需要阻断的地址（同步、纯判断，供保存校验与请求前校验共用）。 */
export function isBlockedIp(rawIp: string): boolean {
  const ip = normalizeIp(stripIpv6Brackets(rawIp));

  if (BLOCKED_EXACT_IPS.has(ip)) return true;

  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map((part) => Number(part));
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // IPv4 链路本地（含云元数据）
    if (a >= 224) return true; // 组播与保留段
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip.startsWith('fe80:')) return true; // IPv6 链路本地
    if (ip.startsWith('ff')) return true; // IPv6 组播
    return false;
  }

  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const normalized = stripIpv6Brackets(hostname).toLowerCase().replace(/\.$/, '');
  return BLOCKED_HOSTNAMES.has(normalized);
}

export class BlockedOutboundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedOutboundError';
  }
}

/**
 * 请求前校验：协议 + 主机名 + DNS 解析结果。
 * 失败抛出 BlockedOutboundError（信息中只包含主机名，不含完整 URL 或 Key）。
 */
export async function assertSafeOutboundUrl(rawUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BlockedOutboundError('目标地址不是合法 URL。');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BlockedOutboundError('目标地址只接受 http:// 或 https:// 协议。');
  }

  const hostname = stripIpv6Brackets(parsed.hostname);

  if (isBlockedHostname(hostname)) {
    throw new BlockedOutboundError(`出于安全考虑，已拒绝访问元数据地址 ${hostname}。`);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new BlockedOutboundError(`出于安全考虑，已拒绝访问链路本地/保留地址 ${hostname}。`);
    }
    return;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new BlockedOutboundError(`无法解析目标域名 ${hostname}，请检查 Base URL。`);
  }

  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      throw new BlockedOutboundError(
        `出于安全考虑，已拒绝访问 ${hostname}（解析到受限地址 ${record.address}）。`,
      );
    }
  }
}
