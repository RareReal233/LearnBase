#!/usr/bin/env node
/**
 * LearnBase 启动器（安装包与源码共用）
 * - 复用已运行的 LearnBase 实例，避免重复起服务
 * - 自动选择 3000–3010 中可用端口
 * - 启动 Next.js 生产服务并在就绪后打开浏览器
 * - 关闭控制台窗口即停止服务
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const host = '127.0.0.1';
const START_PORT = 3000;
const PORT_TRIES = 11;
const nextBin = path.join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next');

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    console.log(`请手动在浏览器打开：${url}`);
  }
}

async function isLearnBase(port) {
  try {
    const response = await fetch(`http://${host}:${port}`, {
      redirect: 'follow',
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return false;
    const text = await response.text();
    return text.includes('LearnBase');
  } catch {
    return false;
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

async function waitForReady(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isLearnBase(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return false;
}

async function main() {
  if (!fs.existsSync(path.join(appDir, '.next', 'BUILD_ID')) || !fs.existsSync(nextBin)) {
    console.error('未找到生产构建或依赖。');
    console.error('请先在项目目录执行：npm install && npm run build');
    process.exit(1);
  }

  let chosenPort = null;
  for (let offset = 0; offset < PORT_TRIES; offset += 1) {
    const port = START_PORT + offset;
    if (await isLearnBase(port)) {
      const url = `http://${host}:${port}`;
      console.log(`LearnBase 已在运行：${url}`);
      openBrowser(url);
      process.exit(0);
    }
    if (await isPortFree(port)) {
      chosenPort = port;
      break;
    }
  }

  if (chosenPort === null) {
    console.error('端口 3000–3010 均被占用，无法启动 LearnBase。');
    process.exit(1);
  }

  const url = `http://${host}:${chosenPort}`;
  console.log('正在启动 LearnBase...');
  console.log(`服务地址：${url}`);
  console.log('保持此窗口开启；关闭窗口或按 Ctrl+C 即可停止服务。\n');

  const child = spawn(process.execPath, [nextBin, 'start', '-H', host, '-p', String(chosenPort)], {
    cwd: appDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });

  let opened = false;
  waitForReady(chosenPort, 60000).then((ready) => {
    if (ready && !opened) {
      opened = true;
      console.log(`\nLearnBase 已就绪：${url}`);
      openBrowser(url);
    } else if (!ready && !child.killed) {
      console.log(`\n启动时间较长，可手动打开：${url}`);
    }
  });

  child.on('error', (error) => {
    console.error(`启动失败：${error.message}`);
    process.exit(1);
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  const stop = () => {
    if (!child.killed) child.kill();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
