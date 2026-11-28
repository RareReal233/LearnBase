import { NextResponse } from 'next/server';
import { getPublicAISettings } from '@/lib/ai/provider';
import { findPreset } from '@/lib/ai/providers';
import { parseAISettingsInput, resolveApiKeyFor, saveStoredAISettings } from '@/lib/ai/settings';
import { assertSameOrigin } from '@/lib/http/guard';
import {
  getPublicMineruSettings,
  readMineruSettings,
  saveMineruSettings,
} from '@/lib/mineru/settings';
import {
  parseReviewLimit,
  readReviewLimits,
  saveReviewLimits,
} from '@/lib/review/settings';
import {
  getPublicSearchSettings,
  readSearchSettings,
  resolveDeepSeekSearchConfig,
  saveSearchSettings,
} from '@/lib/search/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const AI_FIELDS = ['provider', 'baseUrl', 'model', 'apiKey'];

function toReviewPayload() {
  const limits = readReviewLimits();
  return { dueLimit: limits.due, newLimit: limits.new };
}

/** 返回当前配置：AI Key 与 MinerU Token 均只返回掩码。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  return NextResponse.json(
    {
      ok: true,
      settings: getPublicAISettings(),
      mineru: getPublicMineruSettings(),
      search: getPublicSearchSettings(),
      review: toReviewPayload(),
    },
    { headers: NO_STORE },
  );
}

/** 保存 AI 配置与/或 MinerU 配置；留空的 Key / Token 沿用已保存值。 */
export async function PUT(request: Request) {
  // 来源校验必须早于 request.json()，保证伪造请求体不会被解析。
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  const body = raw as Record<string, unknown>;
  const hasAI = AI_FIELDS.some((field) => field in body);
  const hasMineru = 'mineruEnabled' in body || 'mineruToken' in body;
  const hasSearch = 'searchEnabled' in body || 'searchApiKey' in body;
  const hasReview =
    'reviewDueLimit' in body || 'reviewNewLimit' in body || 'reviewDailyLimit' in body;

  if (!hasAI && !hasMineru && !hasSearch && !hasReview) {
    return NextResponse.json({ ok: false, error: '没有需要保存的配置。' }, { status: 400, headers: NO_STORE });
  }

  if (hasAI) {
    const parsed = parseAISettingsInput(raw, { requireApiKey: false });
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE });
    }

    const preset = findPreset(parsed.value.provider);
    const apiKey = resolveApiKeyFor(parsed.value);

    if (!apiKey && !preset?.keyOptional) {
      const label = preset?.label ?? '当前服务商';
      return NextResponse.json(
        { ok: false, error: `${label} 需要填写 API Key。` },
        { status: 400, headers: NO_STORE },
      );
    }

    saveStoredAISettings({ ...parsed.value, apiKey });
  }

  if (hasMineru) {
    const current = readMineruSettings();
    const enabled = typeof body.mineruEnabled === 'boolean' ? body.mineruEnabled : current.enabled;
    const inputToken = typeof body.mineruToken === 'string' ? body.mineruToken.trim() : '';
    const token = inputToken || current.token;

    if (enabled && !token) {
      return NextResponse.json(
        { ok: false, error: '开启云端解析需要填写 MinerU Token。' },
        { status: 400, headers: NO_STORE },
      );
    }

    saveMineruSettings({ enabled, token });
  }

  if (hasSearch) {
    const current = readSearchSettings();
    const enabled = typeof body.searchEnabled === 'boolean' ? body.searchEnabled : current.enabled;
    const inputKey = typeof body.searchApiKey === 'string' ? body.searchApiKey.trim() : '';
    const apiKey = inputKey || current.apiKey;

    if (enabled && !apiKey && !resolveDeepSeekSearchConfig()) {
      return NextResponse.json(
        {
          ok: false,
          error: '开启联网检索需要配置 Tavily Key，或把模型服务商切换为 DeepSeek 并填写 Key。',
        },
        { status: 400, headers: NO_STORE },
      );
    }

    saveSearchSettings({ enabled, apiKey });
  }

  if (hasReview) {
    const current = readReviewLimits();

    // 兼容旧客户端的单一上限：未提供分项时，同一数值同时用于到期卡与新卡。
    const legacyParsed =
      'reviewDailyLimit' in body ? parseReviewLimit(body.reviewDailyLimit, '每日复习上限') : null;
    if (legacyParsed && !legacyParsed.ok) {
      return NextResponse.json({ ok: false, error: legacyParsed.error }, { status: 400, headers: NO_STORE });
    }

    const dueParsed =
      'reviewDueLimit' in body
        ? parseReviewLimit(body.reviewDueLimit, '到期卡每日上限')
        : legacyParsed && legacyParsed.ok
          ? legacyParsed
          : null;
    if (dueParsed && !dueParsed.ok) {
      return NextResponse.json({ ok: false, error: dueParsed.error }, { status: 400, headers: NO_STORE });
    }

    const newParsed =
      'reviewNewLimit' in body
        ? parseReviewLimit(body.reviewNewLimit, '新卡每日上限')
        : legacyParsed && legacyParsed.ok
          ? legacyParsed
          : null;
    if (newParsed && !newParsed.ok) {
      return NextResponse.json({ ok: false, error: newParsed.error }, { status: 400, headers: NO_STORE });
    }

    saveReviewLimits({
      due: dueParsed?.ok ? dueParsed.value : current.due,
      new: newParsed?.ok ? newParsed.value : current.new,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      settings: getPublicAISettings(),
      mineru: getPublicMineruSettings(),
      search: getPublicSearchSettings(),
      review: toReviewPayload(),
    },
    { headers: NO_STORE },
  );
}
