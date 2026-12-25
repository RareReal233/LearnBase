'use client';

import { useEffect } from 'react';

const SPARK_COLORS = [
  'var(--color-brand)',
  'var(--color-accent)',
  'var(--color-warning)',
  'var(--color-success)',
];

/**
 * 全局点击火花：按下按钮 / 可点击控件时在指针处迸发粒子与扩散光环。
 * 纯 DOM + CSS 动画，粒子播完即移除，不挂 React 状态；减弱动态效果时直接跳过。
 */
export function ClickSparkles() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let layer: HTMLDivElement | null = null;
    const timeouts = new Set<number>();

    function getLayer() {
      if (!layer) {
        layer = document.createElement('div');
        layer.className = 'app-spark-layer';
        layer.setAttribute('aria-hidden', 'true');
        document.body.appendChild(layer);
      }
      return layer;
    }

    function scheduleRemove(node: HTMLElement, delay: number) {
      const id = window.setTimeout(() => {
        node.remove();
        timeouts.delete(id);
      }, delay);
      timeouts.add(id);
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      const trigger = target?.closest('button:not(:disabled), [role="button"], .app-btn');
      if (!trigger) return;

      const host = getLayer();
      const x = event.clientX;
      const y = event.clientY;

      const sparkCount = 12;
      for (let index = 0; index < sparkCount; index += 1) {
        const spark = document.createElement('span');
        spark.className = 'app-spark';
        const angle = (Math.PI * 2 * index) / sparkCount + (Math.random() - 0.5) * 0.45;
        const distance = 24 + Math.random() * 30;
        const size = 3.5 + Math.random() * 4.5;
        spark.style.left = `${x}px`;
        spark.style.top = `${y}px`;
        spark.style.width = `${size}px`;
        spark.style.height = `${size}px`;
        spark.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
        spark.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
        spark.style.setProperty('--spark-color', SPARK_COLORS[index % SPARK_COLORS.length]);
        host.appendChild(spark);
        scheduleRemove(spark, 680);
      }

      const ring = document.createElement('span');
      ring.className = 'app-spark-ring';
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      host.appendChild(ring);
      scheduleRemove(ring, 560);
    }

    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      for (const id of timeouts) window.clearTimeout(id);
      timeouts.clear();
      layer?.remove();
      layer = null;
    };
  }, []);

  return null;
}
