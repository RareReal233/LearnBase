import { loadAIConfig, requestCompletion } from '@/lib/ai/provider';
import { redactSecret } from '@/lib/ai/settings';
import type { FlashcardDraft } from './types';

export class FlashcardAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlashcardAIError';
  }
}

function parseDraft(text: string): FlashcardDraft {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new FlashcardAIError('模型返回的内容不是合法 JSON，请重试。');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new FlashcardAIError('模型返回的 JSON 解析失败，请重试。');
  }

  const value = parsed as { front?: unknown; back?: unknown; note?: unknown };
  const front = typeof value.front === 'string' ? value.front.trim() : '';
  const back = typeof value.back === 'string' ? value.back.trim() : '';
  const note = typeof value.note === 'string' ? value.note.trim() : '';

  if (!front || !back) {
    throw new FlashcardAIError('模型返回的闪卡缺少正面或背面内容。');
  }

  return {
    front: front.slice(0, 4000),
    back: back.slice(0, 4000),
    note: note ? note.slice(0, 2000) : null,
  };
}

async function runDraftPrompt(prompt: string): Promise<FlashcardDraft> {
  const config = loadAIConfig();

  try {
    const result = await requestCompletion(config, prompt, {
      maxTokens: 1200,
      timeoutMs: 60_000,
    });
    return parseDraft(result.text);
  } catch (error) {
    const message = error instanceof Error ? error.message : '闪卡生成失败。';
    throw new FlashcardAIError(redactSecret(message, config.apiKey));
  }
}

/** 知识点 → 知识闪卡草稿（用户点击生成时才会发送该知识点内容）。 */
export function draftKnowledgeFlashcard(point: {
  title: string;
  content: string;
  location: string;
  filename: string;
}): Promise<FlashcardDraft> {
  const prompt = [
    '你是学习闪卡助手。请根据下面的知识点生成一张问答式闪卡。',
    '只返回一个 JSON 对象，不要 Markdown 代码块，不要额外说明。',
    '格式：{"front":"正面问题或提示","back":"背面答案","note":"可选解析或补充说明"}',
    '要求：front 不超过 200 字，back 简洁准确，note 写简短解析或补充说明，可为空字符串。',
    '',
    '【知识点标题】',
    point.title,
    '',
    '【知识点内容】',
    point.content,
    '',
    '【原文位置】',
    `${point.filename} · ${point.location}`,
  ].join('\n');

  return runDraftPrompt(prompt);
}

/** 用户输入主题与要点 → 记忆闪卡草稿；确认前不落库。 */
export function draftMemoryFlashcard(topic: string, points: string): Promise<FlashcardDraft> {
  const prompt = [
    '你是学习闪卡助手。请根据用户提供的主题与要点生成一张问答式闪卡。',
    '只返回一个 JSON 对象，不要 Markdown 代码块，不要额外说明。',
    '格式：{"front":"正面问题或提示","back":"背面答案","note":"可选解析或补充说明"}',
    '要求：front 不超过 200 字，back 简洁准确，note 写简短解析或补充说明，可为空字符串。',
    '',
    '【主题】',
    topic,
    '',
    '【要点】',
    points || '（用户未填写，请围绕主题生成）',
  ].join('\n');

  return runDraftPrompt(prompt);
}
