import { NextResponse } from 'next/server';
import { testAIConnection } from '@/lib/ai/provider';
import { findPreset } from '@/lib/ai/providers';
import { parseAISettingsInput, resolveApiKeyFor } from '@/lib/ai/settings';
import type { ResolvedAIConfig } from '@/lib/ai/types';
import { assertSameOrigin } from '@/lib/http/guard';
import { consumeRateLimit } from '@/lib/http/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/**
 * 用表单当前值测试连接（不落库）。
 * 固定发送合成文本 `ping`，max_tokens ≤ 16；返回结果中绝不包含完整 Key。
 */
export async function POST(request: Request) {
  // 来源校验必须早于 request.json()，保证伪造请求体不会被解析。
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  // 简单节流：本地单用户场景下防止误点或脚本刷接口。
  const limit = consumeRateLimit();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '请求过于频繁，请稍后再试。' },
      {
        status: 429,
        headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) },
      },
    );
  }

  const raw = await request.json().catch(() => undefined);
  const parsed = parseAISettingsInput(raw, { requireApiKey: false });

  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE });
  }

  const preset = findPreset(parsed.value.provider);
  const apiKey = resolveApiKeyFor(parsed.value);

  if (!apiKey && !preset?.keyOptional) {
    const label = preset?.label ?? '当前服务商';
    return NextResponse.json(
      { ok: false, error: `${label} 需要填写 API Key 后才能测试连接。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const config: ResolvedAIConfig = {
    provider: parsed.value.provider,
    protocol: preset?.protocol ?? 'openai',
    baseUrl: parsed.value.baseUrl,
    model: parsed.value.model,
    apiKey,
    source: 'db',
  };

  const result = await testAIConnection(config);
  return NextResponse.json(result, { headers: NO_STORE });
}
