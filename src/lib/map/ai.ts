import { loadAIConfig, requestCompletion } from '../ai/provider';
import { chapterNumber, normalizeText } from './catalog';
import type { GeneratedNode, OutOfScopeTopic } from './repository';

export type CatalogPassageText = { ordinal: number; content: string; location: string };

export type PlanResult = {
  nodes: GeneratedNode[];
  outOfScope: OutOfScopeTopic[];
};

export class MapPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MapPlanError';
  }
}

function buildExcerpt(passages: CatalogPassageText[]): string {
  const parts: string[] = [];
  let total = 0;
  for (const passage of passages.slice(0, 40)) {
    const text = passage.content.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) continue;
    if (total + text.length > 6000) break;
    parts.push(text);
    total += text.length;
  }
  return parts.join('\n');
}

function buildDetectPrompt(filename: string, catalogText: string): string {
  return [
    '你是学习资料学科识别助手。',
    `资料文件名：${filename}`,
    '从资料中识别出的目录/章节标题：',
    catalogText,
    '请判断这份资料所属的学科与版本（如「高等数学 · 同济第七版」）。',
    '只输出 JSON，不要代码块或解释：',
    '{"subject":"学科名称","edition":"版本，未知时留空"}',
  ].join('\n');
}

function buildPlanPrompt(input: {
  filename: string;
  subject: string;
  edition: string | null;
  hasCatalog: boolean;
  chapters: string[];
  excerpt: string;
  searchContext?: string;
}): string {
  const lines = [
    '你是学习路线规划助手，负责把一份学习资料拆成「章 → 节 → 小节」三段式学习路线。',
    `资料：《${input.filename}》`,
    `学科：${input.subject}${input.edition ? `（版本：${input.edition}）` : ''}`,
  ];

  if (input.hasCatalog) {
    lines.push(
      '资料中识别出的章（严格限制：只能规划下列章，禁止新增资料中不存在的章，禁止出现更后面的章）：',
      input.chapters.map((chapter, index) => `${index + 1}. ${chapter}`).join('\n'),
    );
  } else {
    lines.push(
      '资料未识别出目录。请严格按原文内容推断章节范围：原文没有涉及的章不得出现（例如原文只有第 1 章，就不得输出第 2 章及以后）。',
    );
  }

  if (input.searchContext) {
    lines.push(
      '以下是联网检索到的网课/资料标题与摘要（仅用于判断章节难度与学习顺序，不得据此新增资料范围之外的章）：',
      input.searchContext,
    );
  }

  lines.push(
    '资料原文摘录（只用于判断范围，不要逐字抄写）：',
    input.excerpt,
    '输出严格 JSON（不要代码块、不要额外说明）：',
    '{"nodes":[{"title":"第1章 …","difficulty":3,"children":[{"title":"1.1 …","difficulty":2,"children":[{"title":"1.1.1 …","difficulty":2}]}]}],"outOfScope":[{"title":"资料之外的主题","reason":"一句话说明"}]}',
    '要求：',
    '- nodes 最多三层（章 → 节 → 小节），根节点只能是章；',
    '- difficulty 必须是 1–5 的整数（1 最易，5 最难）；',
    '- 每个章至少 1 个节，节下小节可选，标题尽量来自原文；',
    '- outOfScope 只放「按学科常规应有、但本资料没有覆盖」的后续主题，禁止把资料范围内的主题放进去，也不会生成节点。',
  );

  return lines.join('\n');
}

function extractJson(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function clampDifficulty(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 3;
  return Math.min(5, Math.max(1, Math.round(number)));
}

function cleanNode(raw: unknown, depth: number): GeneratedNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String((raw as { title?: unknown }).title ?? '').trim().slice(0, 120);
  if (!title) return null;

  const childrenRaw = (raw as { children?: unknown }).children;
  const children: GeneratedNode[] = [];
  if (depth < 2 && Array.isArray(childrenRaw)) {
    for (const child of childrenRaw.slice(0, 10)) {
      const cleaned = cleanNode(child, depth + 1);
      if (cleaned) children.push(cleaned);
    }
  }

  return {
    title,
    difficulty: clampDifficulty((raw as { difficulty?: unknown }).difficulty),
    documentId: null,
    location: null,
    children,
  };
}

function chapterMatches(title: string, allowedNumbers: Set<string>, allowedTitles: string[]): boolean {
  const number = chapterNumber(title);
  if (number && allowedNumbers.size > 0) return allowedNumbers.has(number);

  const normalized = normalizeText(title);
  if (!normalized) return false;
  return allowedTitles.some((allowed) => {
    if (!allowed) return false;
    return normalized.includes(allowed) || allowed.includes(normalized);
  });
}

/**
 * 解析并约束 AI 返回的路线。
 * 有目录时根节点必须落在已识别章节内；无法匹配时回退为「仅章」的安全路线。
 */
export function parseMapPlan(
  text: string,
  options: { hasCatalog: boolean; chapters: string[] },
): PlanResult {
  const data = extractJson(text);
  if (!data || typeof data !== 'object') {
    throw new MapPlanError('AI 返回内容解析失败，请重试。');
  }

  const rawNodes = Array.isArray((data as { nodes?: unknown }).nodes)
    ? ((data as { nodes: unknown[] }).nodes)
    : [];
  const cleaned: GeneratedNode[] = [];
  for (const raw of rawNodes.slice(0, 20)) {
    const node = cleanNode(raw, 0);
    if (node) cleaned.push(node);
  }

  let nodes = cleaned;
  if (options.hasCatalog) {
    const allowedNumbers = new Set(
      options.chapters.map((chapter) => chapterNumber(chapter)).filter((value): value is string => Boolean(value)),
    );
    const allowedTitles = options.chapters.map((chapter) => normalizeText(chapter)).filter(Boolean);

    nodes = cleaned.filter((node) => chapterMatches(node.title, allowedNumbers, allowedTitles));

    if (nodes.length === 0) {
      nodes = options.chapters.map((chapter) => ({
        title: chapter,
        difficulty: 3,
        documentId: null,
        location: null,
        children: [],
      }));
    }
  }

  if (nodes.length === 0) {
    throw new MapPlanError('AI 未返回可用的章节路线，请重试。');
  }

  const rawOutOfScope = Array.isArray((data as { outOfScope?: unknown }).outOfScope)
    ? ((data as { outOfScope: unknown[] }).outOfScope)
    : [];

  const nodeTitles = new Set<string>();
  const collectTitles = (list: GeneratedNode[]): void => {
    for (const node of list) {
      nodeTitles.add(normalizeText(node.title));
      collectTitles(node.children);
    }
  };
  collectTitles(nodes);

  const outOfScope: OutOfScopeTopic[] = [];
  for (const entry of rawOutOfScope.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue;
    const title = String((entry as { title?: unknown }).title ?? '').trim().slice(0, 120);
    if (!title) continue;
    const normalized = normalizeText(title);
    if (nodeTitles.has(normalized)) continue;
    outOfScope.push({
      title,
      reason: String((entry as { reason?: unknown }).reason ?? '').trim().slice(0, 200),
    });
  }

  return { nodes, outOfScope };
}

/** 学科判断：只发送目录/章节标题，不发送全文。 */
export async function detectSubject(input: {
  filename: string;
  catalogText: string;
}): Promise<{ subject: string; edition: string | null }> {
  const config = loadAIConfig();
  const result = await requestCompletion(config, buildDetectPrompt(input.filename, input.catalogText), {
    maxTokens: 300,
    timeoutMs: 60_000,
  });

  const data = extractJson(result.text);
  if (!data || typeof data !== 'object') {
    throw new MapPlanError('AI 未返回可用的学科信息，请重试。');
  }

  const subject = String((data as { subject?: unknown }).subject ?? '').trim().slice(0, 80);
  const edition = String((data as { edition?: unknown }).edition ?? '').trim().slice(0, 80);
  if (!subject) {
    throw new MapPlanError('AI 未能判断学科，请手动填写后继续。');
  }

  return { subject, edition: edition || null };
}

/** 路线规划：资料原文摘录会随请求发送到用户配置的模型服务商（显式触发）。 */
export async function planMap(input: {
  filename: string;
  subject: string;
  edition: string | null;
  hasCatalog: boolean;
  chapters: string[];
  passages: CatalogPassageText[];
  searchContext?: string;
}): Promise<PlanResult> {
  const config = loadAIConfig();
  const prompt = buildPlanPrompt({
    filename: input.filename,
    subject: input.subject,
    edition: input.edition,
    hasCatalog: input.hasCatalog,
    chapters: input.chapters,
    excerpt: buildExcerpt(input.passages),
    searchContext: input.searchContext,
  });

  const result = await requestCompletion(config, prompt, {
    maxTokens: 3000,
    timeoutMs: 60_000,
  });

  return parseMapPlan(result.text, {
    hasCatalog: input.hasCatalog,
    chapters: input.chapters,
  });
}

/** 为节点匹配原文位置：标题归一化后在前若干段中查找包含关系，匹配不到留空。 */
export function attachNodeLocations(
  nodes: GeneratedNode[],
  passages: CatalogPassageText[],
  documentId: number,
): void {
  const normalizedPassages = passages.map((passage) => ({
    normalized: normalizeText(passage.content),
    location: passage.location,
  }));

  const visit = (list: GeneratedNode[]): void => {
    for (const node of list) {
      const normalized = normalizeText(node.title);
      const key = normalized.slice(0, 12);
      if (key.length >= 3) {
        const hit = normalizedPassages.find((passage) => passage.normalized.includes(key));
        if (hit) {
          node.documentId = documentId;
          node.location = hit.location;
        }
      }
      visit(node.children);
    }
  };

  visit(nodes);
}
