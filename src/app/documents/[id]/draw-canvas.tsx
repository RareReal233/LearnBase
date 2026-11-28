'use client';

import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { DrawStroke } from '@/lib/reader-notes/repository';

const CANVAS_WIDTH = 900;
const CANVAS_HEIGHT = 240;
const STROKE_WIDTH = 0.0045;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** 用主题色绘制笔迹；坐标是 0–1 的百分比，与画布显示尺寸无关。 */
function renderStrokes(canvas: HTMLCanvasElement, strokes: DrawStroke[]): void {
  const context = canvas.getContext('2d');
  if (!context) return;

  const styles = getComputedStyle(canvas);
  const ink = styles.getPropertyValue('--color-ink').trim() || '#0f172a';
  const surface = styles.getPropertyValue('--color-surface').trim() || '#ffffff';

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = surface;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = ink;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    context.lineWidth = Math.max(1, stroke.width * canvas.width);
    context.beginPath();
    stroke.points.forEach((point, index) => {
      const x = point.x * canvas.width;
      const y = point.y * canvas.height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  }
}

type DrawPadProps = {
  drawing: boolean;
  onSave: (strokes: DrawStroke[]) => void;
  onCancel: () => void;
};

/** 页级手写小画板：鼠标 / 触摸绘制，按画布百分比坐标保存。 */
export function DrawPad({ drawing, onSave, onCancel }: DrawPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef<boolean>(false);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) renderStrokes(canvas, strokes);
  }, [strokes]);

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    };
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (drawing) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    activeRef.current = true;
    const point = pointFromEvent(event);
    setStrokes((current) => [...current, { width: STROKE_WIDTH, points: [point] }]);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!activeRef.current) return;
    const point = pointFromEvent(event);
    setStrokes((current) => {
      if (current.length === 0) return current;
      const next = current.slice();
      const last = next[next.length - 1];
      next[next.length - 1] = { ...last, points: [...last.points, point] };
      return next;
    });
  }

  function finishStroke() {
    if (!activeRef.current) return;
    activeRef.current = false;
    // 单击只落下 1 个点：补一个极近点，保证满足「至少 2 点」的落库校验。
    setStrokes((current) => {
      if (current.length === 0) return current;
      const last = current[current.length - 1];
      if (last.points.length >= 2) return current;
      const next = current.slice();
      next[next.length - 1] = {
        ...last,
        points: [last.points[0], { x: clamp01(last.points[0].x + 0.0001), y: last.points[0].y }],
      };
      return next;
    });
  }

  return (
    <div className="mt-2 rounded-control border border-dashed border-line-strong bg-surface p-2">
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="h-auto w-full touch-none rounded-control border border-line bg-surface"
        aria-label="手写画板"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={finishStroke}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-meta app-subtle">
          {drawing ? '正在保存手写…' : '在本页画板上书写，保存后按页回显'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStrokes([])}
            disabled={drawing}
            className="app-btn app-btn-secondary control-sm"
          >
            清除
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={drawing}
            className="app-btn app-btn-secondary control-sm"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => onSave(strokes)}
            disabled={drawing || strokes.length === 0}
            className="app-btn app-btn-primary control-sm"
          >
            {drawing ? '保存中…' : '保存手写'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 只读回显已有手写记录。 */
export function DrawPreview({ strokes }: { strokes: DrawStroke[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) renderStrokes(canvas, strokes);
  }, [strokes]);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className="mt-2 h-auto w-full rounded-control border border-line bg-surface"
      aria-label="手写记录回显"
    />
  );
}
