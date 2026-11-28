import { loadAIConfig, requestCompletion } from '../ai/provider';
import type { MapLevel } from './repository';

export type ResourceCandidate = {
  nodeId: number;
  title: string;
  url: string;
  kind: string;
  source: 'search' | 'ai_pick';
  note: string;
};

export type ResourceNodeInput = {
  id: number;
  parentId: number | null;
  level: MapLevel;
  title: string;
};

export type ResourceChapterGroup = {
  chapterId: number;
  chapterTitle: string;
  nodes: ResourceNodeInput[];
};

const RESOURCE_TYPES = ['网课', '书籍', '网站', '文章'] as const;
const MAX_TITLE_LENGTH = 160;
const MAX_URL_LENGTH = 500;
const MAX_NOTE_LENGTH = 240;
const MAX_CANDIDATES = 60;
export const MAX_BATCH_NODES = 12;

export class ResourceAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResourceAIError';
  }
}

function normalizeText(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function extractJsonArray(text: string): unknown[] | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  try {
    const data = JSON.parse(trimmed) as unknown;
    return Array.isArray(data) ? data : null;
  } catch {
    const start = trimmed.indexOf('[');
    const end = trimmed.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        const data = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
        return Array.isArray(data) ? data : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function chapterKeyFor(node: ResourceNodeInput, byId: Map<number, ResourceNodeInput>): number {
  let current = node;
  const seen = new Set<number>([current.id]);
  while (current.parentId !== null) {
    const parent = byId.get(current.parentId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    current = parent;
  }
  return current.id;
}

/** 目标节点按所属章分组，供按章分批调用模型。 */
export function groupTargetsByChapter(
  allNodes: ResourceNodeInput[],
  targets: ResourceNodeInput[],
): ResourceChapterGroup[] {
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  const groups = new Map<number, ResourceChapterGroup>();

  for (const target of targets) {
    const chapterId = chapterKeyFor(target, byId);
    const chapterTitle = byId.get(chapterId)?.title ?? target.title;
    const group = groups.get(chapterId) ?? { chapterId, chapterTitle, nodes: [] };
    group.nodes.push(target);
    groups.set(chapterId, group);
  }

  return [...groups.values()];
}

/** 每批最多 12 个节点，且始终落在同一章内。 */
export function chunkGroupNodes(nodes: ResourceNodeInput[]): ResourceNodeInput[][] {
  const chunks: ResourceNodeInput[][] = [];
  for (let index = 0; index < nodes.length; index += MAX_BATCH_NODES) {
    chunks.push(nodes.slice(index, index + MAX_BATCH_NODES));
  }
  return chunks;
}

export function buildResourcePrompt(input: {
  subject: string;
  chapterTitle: string;
  nodes: ResourceNodeInput[];
}): string {
  return [
    '你是学习资源推荐助手。请为下列节点推荐外部学习资源（网课、书籍、网站、文章）。',
    `学科：${input.subject}`,
    `当前章：${input.chapterTitle}`,
    '待推荐节点（只能从这些节点中选择，nodeId 必须原样使用）：',
    JSON.stringify(input.nodes.map((node) => ({ nodeId: node.id, title: node.title }))),
    `要求：每个节点 1–3 条资源；type 只能是 ${RESOURCE_TYPES.join(' / ')}；`,
    '只有确定存在时才给 url，且必须以 http:// 或 https:// 开头；不确定时省略 url。',
    'reason 用一句话说明推荐理由；不要编造资料原文；不要输出 JSON 以外的内容。',
    '只输出 JSON 数组：',
    '[{"nodeId":1,"title":"资源名","type":"网课","url":"https://example.com","reason":"一句话理由"}]',
  ].join('\n');
}

/** 解析 AI 推荐：非法 URL 只保留标题/类型；节点必须属于本批。 */
export function parseResourceCandidates(
  text: string,
  nodes: ResourceNodeInput[],
): ResourceCandidate[] {
  const data = extractJsonArray(text);
  if (!data) {
    throw new ResourceAIError('AI 返回内容解析失败，请重试。');
  }

  const allowed = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const candidates: ResourceCandidate[] = [];

  for (const entry of data) {
    if (candidates.length >= MAX_CANDIDATES) break;
    if (!entry || typeof entry !== 'object') continue;

    const record = entry as Record<string, unknown>;
    const nodeId = Number(record.nodeId);
    if (!Number.isInteger(nodeId) || !allowed.has(nodeId)) continue;

    const title = normalizeText(record.title, MAX_TITLE_LENGTH);
    if (!title) continue;

    const type = normalizeText(record.type, 20);
    if (!(RESOURCE_TYPES as readonly string[]).includes(type)) continue;

    const rawUrl = normalizeText(record.url, MAX_URL_LENGTH);
    const url = rawUrl && isValidHttpUrl(rawUrl) ? rawUrl.slice(0, MAX_URL_LENGTH) : '';
    const note = normalizeText(record.reason, MAX_NOTE_LENGTH);

    const key = `${nodeId}:${title.toLowerCase()}:${url}`;
    if (seen.has(key)) continue;
    seen.add(key);

    candidates.push({
      nodeId,
      title,
      url,
      kind: type,
      source: 'ai_pick',
      note,
    });
  }

  return candidates;
}

/** 调用模型为一批（≤ 一章的节点）推荐资源，只返回候选，不写库。 */
export async function suggestChapterResources(input: {
  subject: string;
  chapterTitle: string;
  nodes: ResourceNodeInput[];
}): Promise<ResourceCandidate[]> {
  if (input.nodes.length === 0) return [];

  let config;
  try {
    config = loadAIConfig();
  } catch (error) {
    const message = error instanceof Error ? error.message : '模型配置不可用。';
    throw new ResourceAIError(message);
  }

  const result = await requestCompletion(config, buildResourcePrompt(input), {
    maxTokens: 2200,
    timeoutMs: 60_000,
  });

  return parseResourceCandidates(result.text, input.nodes);
}
