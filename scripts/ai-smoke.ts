import fs from 'node:fs';
import path from 'node:path';
import { loadAIConfig, pingAI } from '../src/lib/ai/provider';

/**
 * `npx tsx scripts/ai-smoke.ts` 不会自动加载 .env，
 * 这里做一次最小实现的环境变量加载（不覆盖已存在的环境变量）。
 * 配置解析顺序仍由 provider 决定：数据库优先，.env 回退。
 */
function loadLocalEnv(): void {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;

    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex <= 0) continue;

      const key = trimmed.slice(0, separatorIndex).trim();
      let value = trimmed.slice(separatorIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();

  try {
    // 只打印来源与模型名，不打印 Key。
    const config = loadAIConfig();
    console.log(
      `配置来源：${config.source === 'db' ? '本地数据库（优先）' : '.env'} · 服务商：${config.provider} · 模型：${config.model}`,
    );

    const reply = await pingAI();
    console.log('AI 连通性冒烟成功，模型回复：');
    console.log(reply);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`AI 连通性冒烟失败：${message}`);
    process.exitCode = 1;
  }
}

void main();
