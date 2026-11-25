import { NextResponse } from 'next/server';
import { getPublicAISettings } from '@/lib/ai/provider';
import { findPreset } from '@/lib/ai/providers';
import { parseAISettingsInput, resolveApiKeyFor, saveStoredAISettings } from '@/lib/ai/settings';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 返回当前配置，apiKey 恒为掩码。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, settings: getPublicAISettings() }, { headers: NO_STORE });
}

/** 保存配置：Key 留空时沿用已保存的同服务商 Key。 */
export async function PUT(request: Request) {
  // 来源校验必须早于 request.json()，保证伪造请求体不会被解析。
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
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
    return NextResponse.json({ ok: false, error: `${label} 需要填写 API Key。` }, { status: 400, headers: NO_STORE });
  }

  saveStoredAISettings({ ...parsed.value, apiKey });

  return NextResponse.json({ ok: true, settings: getPublicAISettings() }, { headers: NO_STORE });
}
