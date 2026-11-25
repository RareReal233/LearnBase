import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 这些依赖是原生模块或包含动态 require，交给 Node 运行时直接加载，
  // 避免被 bundler 打平后丢失 .node 二进制或 worker 资源。
  serverExternalPackages: ['better-sqlite3', 'pdf-parse', 'mammoth'],
};

export default nextConfig;
