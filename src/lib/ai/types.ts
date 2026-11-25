/** AI 配置相关的共享类型（纯类型文件，可被客户端组件安全引入）。 */

export type AIProtocol = 'openai' | 'anthropic' | 'gemini';

export type AIProviderPreset = {
  id: string;
  label: string;
  protocol: AIProtocol;
  baseUrl: string;
  defaultModel: string;
  /** 允许留空 API Key（如本地 Ollama）。 */
  keyOptional?: boolean;
  note?: string;
};

/** 服务端解析后的可用配置。 */
export type ResolvedAIConfig = {
  provider: string;
  protocol: AIProtocol;
  baseUrl: string;
  model: string;
  /** 明文 Key 只存在于服务端内存 / 本地 SQLite，绝不返回给浏览器。 */
  apiKey: string;
  source: 'db' | 'env';
};

/** 返回给浏览器的配置视图：apiKey 恒为掩码。 */
export type PublicAISettings = {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
  updatedAt: string;
  source: 'db' | 'env' | 'default';
};

export type AITestResult = {
  ok: boolean;
  latencyMs: number;
  status?: number;
  reply?: string;
  error?: string;
};
