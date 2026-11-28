export type SearchChannel = 'tavily' | 'deepseek';

export const SEARCH_CHANNEL_HINT =
  '配置 Tavily Key，或把模型服务商切换为 DeepSeek 并填写 Key';

export function searchChannelLabel(channel: SearchChannel | null): string {
  if (channel === 'tavily') return 'Tavily';
  if (channel === 'deepseek') return 'DeepSeek（复用模型配置）';
  return '未配置';
}

export function searchChannelBadgeLabel(channel: SearchChannel | null): string {
  if (channel === 'tavily') return 'Tavily 已配置';
  if (channel === 'deepseek') return 'DeepSeek（复用模型配置）';
  return '未配置';
}
