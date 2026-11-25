/**
 * 同源校验（防 CSRF / DNS rebinding）。
 *
 * 攻击场景：用户在本机运行 dev 服务时，恶意网页可用「简单请求」（如 text/plain）
 * 跨站调用 PUT /api/settings 或 POST /api/settings/test，且不带 preflight。
 * 若请求里 apiKey 留空、baseUrl 指向攻击者服务器，服务端「留空沿用已保存 Key」
 * 的逻辑就会把真实 Key 发到外部。这里在解析请求体之前先做来源校验。
 *
 * 规则：
 * 1. Host 头必须是 localhost / 127.0.0.1 / [::1]（允许带端口），否则拒绝，
 *    防止 DNS rebinding 把攻击者域名解析到 127.0.0.1；
 * 2. 若带 Origin 头，其 host（含端口）必须与请求的 Host 完全一致，否则拒绝；
 * 3. 无 Origin 头（curl、脚本调用）放行，避免影响本地命令行使用。
 *
 * 注意：拒绝信息中不包含任何请求头原文，避免请求头内容进入日志。
 */

export type SameOriginResult =
  | { ok: true }
  | { ok: false; status: 403; error: string };

const REJECTED: SameOriginResult = { ok: false, status: 403, error: '拒绝跨站请求。' };

/** 只允许本机回环地址。IPv6 在 URL 解析结果中带方括号。 */
const ALLOWED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function parseHostHeader(value: string): URL | null {
  try {
    const parsed = new URL(`http://${value}`);
    // Host 头只允许 host[:port]，出现路径、账号信息等异常形态一律视为非法。
    if (parsed.username || parsed.password) return null;
    if (parsed.pathname !== '/') return null;
    if (parsed.search || parsed.hash) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function assertSameOrigin(request: Request): SameOriginResult {
  const hostHeader = request.headers.get('host');
  if (!hostHeader) return REJECTED;

  const hostUrl = parseHostHeader(hostHeader);
  if (!hostUrl) return REJECTED;

  // 1. 防 DNS rebinding：只接受本机回环 Host。
  if (!ALLOWED_HOSTNAMES.has(hostUrl.hostname)) return REJECTED;

  // 3. 无 Origin 视为非浏览器调用（curl / 脚本），放行。
  const originHeader = request.headers.get('origin');
  if (!originHeader) return { ok: true };

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    // 例如沙箱 iframe 发送的 "null"，无法解析即拒绝。
    return REJECTED;
  }

  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return REJECTED;

  // 2. Origin 与 Host 必须一致（hostname + port）。
  if (originUrl.hostname !== hostUrl.hostname) return REJECTED;
  if (originUrl.port !== hostUrl.port) return REJECTED;

  return { ok: true };
}
