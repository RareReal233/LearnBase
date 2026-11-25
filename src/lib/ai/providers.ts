import type { AIProtocol, AIProviderPreset } from './types';

/**
 * 主流服务商预设。默认模型为撰写时的常用型号，允许用户自行修改。
 * Anthropic 走原生 /messages 协议，Gemini 走原生 generateContent 协议，
 * 其余均按 OpenAI 兼容的 /chat/completions 协议调用。
 */
export const PROVIDER_PRESETS: AIProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'moonshot',
    label: 'Moonshot（Kimi）',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
  },
  {
    id: 'qwen',
    label: '通义千问（DashScope）',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    note: '使用 Anthropic 原生 /messages 协议。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    note: '使用 Gemini 原生 generateContent 协议。',
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    keyOptional: true,
    note: '本地服务，API Key 可留空；http 明文仅限本机使用。',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    protocol: 'openai',
    baseUrl: '',
    defaultModel: '',
    note: '填写任意 OpenAI 兼容的 Base URL（通常以 /v1 结尾）。',
  },
];

export function findPreset(id: string): AIProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

export function resolveProtocol(providerId: string): AIProtocol {
  return findPreset(providerId)?.protocol ?? 'openai';
}
