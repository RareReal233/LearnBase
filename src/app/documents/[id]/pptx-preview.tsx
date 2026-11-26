'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

/** pptx-wasm 仅在浏览器端加载，避免 SSR 阶段实例化 WASM。 */
const PresentationViewer = dynamic(
  () => import('pptx-wasm/react').then((module) => module.PresentationViewer),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-[640px] w-full place-items-center rounded-control border border-line bg-canvas text-body app-subtle">
        正在加载原件渲染器…
      </div>
    ),
  },
);

type Props = {
  src: string;
  /** 0-based slide index。 */
  slideIndex: number;
};

/** PPTX 原件视图：pptx-wasm 浏览器本地渲染，文件不上传。 */
export function PptxPreview({ src, slideIndex }: Props) {
  const [error, setError] = useState<string | null>(null);

  if (error) {
    return (
      <div className="rounded-control border border-warning-line bg-warning-surface p-4 text-body text-warning">
        <p className="font-medium">原件渲染失败</p>
        <p className="mt-1 break-words">{error}</p>
        <p className="mt-2 text-meta">解析件阅读不受影响，可切回「解析件」继续阅读。</p>
      </div>
    );
  }

  return (
    <div>
      <PresentationViewer
        src={src}
        slide={slideIndex}
        width="100%"
        height={640}
        onError={(viewerError) => setError(viewerError.message)}
        renderError={(renderError) => (
          <div className="rounded-control border border-warning-line bg-warning-surface p-4 text-body text-warning">
            <p className="font-medium">当前 slide 渲染失败</p>
            <p className="mt-1 break-words">{renderError.message}</p>
            <p className="mt-2 text-meta">解析件阅读不受影响，可切回「解析件」继续阅读。</p>
          </div>
        )}
      />
      <p className="mt-2 text-meta app-subtle">
        原件由 pptx-wasm 在浏览器本地渲染，文件不会上传；排版与 PowerPoint 可能存在细微差异。
      </p>
    </div>
  );
}
