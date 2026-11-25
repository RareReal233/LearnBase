import path from 'node:path';
import JSZip from 'jszip';
import {
  ParseError,
  errorMessage,
  type AssetBBox,
  type ParsedAsset,
  type ParsedPassage,
} from './types';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

/** 常见 16:9 幻灯片尺寸（EMU），presentation.xml 缺失时兜底。 */
const DEFAULT_SLIDE_WIDTH = 12192000;
const DEFAULT_SLIDE_HEIGHT = 6858000;

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** 把 slide 关系里的图片 Target 归一化为 zip 内路径（如 ../media/image1.png）。 */
function normalizeMediaPath(target: string): string | null {
  if (!target) return null;
  const withoutLeadingSlash = target.startsWith('/') ? target.slice(1) : target;
  return path.posix.normalize(`ppt/slides/${withoutLeadingSlash}`);
}

/** 解析 slide 的 rels：rId -> zip 内图片路径。 */
function parseImageRelationships(relsXml: string): Map<string, string> {
  const map = new Map<string, string>();
  const elements = relsXml.match(/<Relationship\b[^>]*\/?>/g) ?? [];

  for (const element of elements) {
    const type = /Type="([^"]+)"/.exec(element)?.[1] ?? '';
    const id = /Id="([^"]+)"/.exec(element)?.[1] ?? '';
    const target = /Target="([^"]+)"/.exec(element)?.[1] ?? '';
    if (!id || !target || !type.includes('/image')) continue;

    const mediaPath = normalizeMediaPath(target);
    if (mediaPath) map.set(id, mediaPath);
  }

  return map;
}

function readTagAttribute(tag: string | undefined, name: string): number | null {
  if (!tag) return null;
  const match = new RegExp(`\\b${name}="(-?\\d+)"`).exec(tag);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/** 从 <p:pic> 中读取图片关系与位置（x/y/cx/cy，EMU）。 */
function extractPictures(xml: string): Array<{ relId: string; bbox: AssetBBox | null }> {
  const pictures: Array<{ relId: string; bbox: AssetBBox | null }> = [];
  const picBlocks = xml.match(/<p:pic\b[\s\S]*?<\/p:pic>/g) ?? [];

  for (const block of picBlocks) {
    const relId = /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(block)?.[1];
    if (!relId) continue;

    const offTag = /<a:off\b[^>]*>/.exec(block)?.[0];
    const extTag = /<a:ext\b(?=[^>]*\bcx=")(?=[^>]*\bcy=")[^>]*>/.exec(block)?.[0];

    const x = readTagAttribute(offTag, 'x');
    const y = readTagAttribute(offTag, 'y');
    const cx = readTagAttribute(extTag, 'cx');
    const cy = readTagAttribute(extTag, 'cy');

    const bbox =
      x !== null && y !== null && cx !== null && cy !== null && cx > 0 && cy > 0
        ? { x, y, cx, cy }
        : null;

    pictures.push({ relId, bbox });
  }

  return pictures;
}

/** 按段落（<a:p>）拼接 run（<a:t>）文本。 */
function extractSlideText(xml: string): string {
  const paragraphs = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)]
    .map((match) =>
      [...match[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)]
        .map((run) => decodeXmlEntities(run[1]))
        .join('')
        .trim(),
    )
    .filter(Boolean);

  if (paragraphs.length > 0) return paragraphs.join('\n');

  return [...xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)]
    .map((match) => decodeXmlEntities(match[1]).trim())
    .filter(Boolean)
    .join('\n');
}

function extractSlideSize(presentationXml: string | null): { width: number; height: number } {
  if (!presentationXml) {
    return { width: DEFAULT_SLIDE_WIDTH, height: DEFAULT_SLIDE_HEIGHT };
  }

  const tag = /<p:sldSz\b[^>]*>/.exec(presentationXml)?.[0];
  const width = readTagAttribute(tag, 'cx');
  const height = readTagAttribute(tag, 'cy');

  return {
    width: width && width > 0 ? width : DEFAULT_SLIDE_WIDTH,
    height: height && height > 0 ? height : DEFAULT_SLIDE_HEIGHT,
  };
}

/**
 * PPTX（OpenXML）：用 jszip 读取 ppt/slides/slideN.xml 提取文本与图片，
 * 图片同时读取 x/y/cx/cy（EMU）与幻灯片尺寸，供详情页按原排版还原。
 * location 统一记为 `slide N`。
 */
export async function parsePptx(
  buffer: Buffer,
): Promise<{ passages: ParsedPassage[]; assets: ParsedAsset[] }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw new ParseError(`PPTX 解析失败：文件可能已损坏（${errorMessage(error)}）`);
  }

  const presentationXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? null;
  const slideSize = extractSlideSize(presentationXml);

  const slides = Object.keys(zip.files)
    .map((name) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(name);
      return match ? { name, slideNumber: Number(match[1]) } : null;
    })
    .filter((entry): entry is { name: string; slideNumber: number } => entry !== null)
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (slides.length === 0) {
    throw new ParseError('未在 PPTX 中找到幻灯片，可能不是有效的演示文稿。');
  }

  const passages: ParsedPassage[] = [];
  const assets: ParsedAsset[] = [];
  let imageIndex = 0;

  for (const slide of slides) {
    const slideFile = zip.file(slide.name);
    if (!slideFile) continue;

    const xml = await slideFile.async('string');
    const text = extractSlideText(xml);

    const relsFile = zip.file(`ppt/slides/_rels/slide${slide.slideNumber}.xml.rels`);
    const imageMap = relsFile ? parseImageRelationships(await relsFile.async('string')) : new Map();

    for (const picture of extractPictures(xml)) {
      const mediaPath = imageMap.get(picture.relId);
      if (!mediaPath) continue;

      const imageFile = zip.file(mediaPath);
      if (!imageFile) continue;

      const extension = path.posix.extname(mediaPath).toLowerCase();
      if (!IMAGE_EXTENSIONS.has(extension)) continue;

      const data = await imageFile.async('nodebuffer');
      imageIndex += 1;
      assets.push({
        slide: slide.slideNumber,
        name: `${imageIndex}${extension}`,
        data,
        bbox: picture.bbox ?? undefined,
        slideWidth: slideSize.width,
        slideHeight: slideSize.height,
      });
    }

    if (text) {
      passages.push({
        ordinal: passages.length,
        content: text,
        location: `slide ${slide.slideNumber}`,
      });
    }
  }

  if (passages.length === 0 && assets.length === 0) {
    throw new ParseError('未能从 PPTX 中提取到文本或图片。');
  }

  return { passages, assets };
}
