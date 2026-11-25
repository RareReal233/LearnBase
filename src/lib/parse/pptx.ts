import path from 'node:path';
import JSZip from 'jszip';
import { ParseError, errorMessage, type ParsedAsset, type ParsedPassage } from './types';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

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

function collectImageRelationships(relsXml: string): string[] {
  const targets: string[] = [];
  const elements = relsXml.match(/<Relationship\b[^>]*\/?>/g) ?? [];

  for (const element of elements) {
    const type = /Type="([^"]+)"/.exec(element)?.[1] ?? '';
    const target = /Target="([^"]+)"/.exec(element)?.[1] ?? '';
    if (type.includes('/image') && target) {
      targets.push(target);
    }
  }

  return targets;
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

/**
 * PPTX（OpenXML）：用 jszip 读取 ppt/slides/slideN.xml 提取文本，
 * 并抽取页内图片交给上层落盘到 data/files/<id>/slides/slide-N/。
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
    if (relsFile) {
      const relsXml = await relsFile.async('string');

      for (const target of collectImageRelationships(relsXml)) {
        const mediaPath = normalizeMediaPath(target);
        if (!mediaPath) continue;

        const imageFile = zip.file(mediaPath);
        if (!imageFile) continue;

        const extension = path.posix.extname(mediaPath).toLowerCase();
        if (!IMAGE_EXTENSIONS.has(extension)) continue;

        const data = await imageFile.async('nodebuffer');
        imageIndex += 1;
        assets.push({ slide: slide.slideNumber, name: `${imageIndex}${extension}`, data });
      }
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
