/**
 * 学习地图的思维导图树布局（纯计算，不依赖布局库）。
 *
 * - 资料根节点在最左，章为一级分支向右展开，节/小节依次向右；
 * - 同一父节点的子节点纵向排列，父节点落在子节点包络的垂直中心；
 * - `posX / posY` 非空的节点使用自定义坐标（拖动后落库），其余保持自动布局；
 * - 节点间用三次贝塞尔曲线连接，控制点水平外扩，保证曲线平滑。
 */

export type LayoutNode = {
  id: number;
  parentId: number | null;
  level: 'chapter' | 'section' | 'subsection';
  ordinal: number;
  posX: number | null;
  posY: number | null;
};

export const ROOT_ID = 0;
export const NODE_WIDTH = 236;
export const NODE_HEIGHT = 62;
export const ROOT_WIDTH = 280;
export const ROOT_HEIGHT = 76;
export const COLUMN_GAP = 108;
export const ROW_GAP = 24;
export const CHAPTER_GAP = 46;

export type Box = {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TreeEdge = {
  key: string;
  parentId: number;
  childId: number;
  path: string;
  /** 贝塞尔曲线中点，用于放置「已绑定原文」圆点。 */
  midX: number;
  midY: number;
};

export type TreeLayout = {
  root: Box;
  boxes: Box[];
  byId: Map<number, Box>;
  edges: TreeEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
};

function byOrdinal<T extends { ordinal: number; id: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.ordinal - b.ordinal || a.id - b.id);
}

export function layoutTree(nodes: LayoutNode[]): TreeLayout {
  const childrenOf = new Map<number | null, LayoutNode[]>();
  for (const node of nodes) {
    const list = childrenOf.get(node.parentId) ?? [];
    list.push(node);
    childrenOf.set(node.parentId, list);
  }
  for (const [key, list] of childrenOf) {
    childrenOf.set(key, byOrdinal(list));
  }

  const heightMemo = new Map<number, number>();
  const subtreeHeight = (node: LayoutNode): number => {
    const cached = heightMemo.get(node.id);
    if (cached !== undefined) return cached;
    const children = childrenOf.get(node.id) ?? [];
    const height =
      children.length === 0
        ? NODE_HEIGHT
        : children.reduce((sum, child) => sum + subtreeHeight(child), 0) +
          ROW_GAP * (children.length - 1);
    heightMemo.set(node.id, height);
    return height;
  };

  const boxes: Box[] = [];
  const byId = new Map<number, Box>();

  const xAtDepth = (depth: number): number => {
    if (depth <= 0) return 0;
    return ROOT_WIDTH + COLUMN_GAP + (depth - 1) * (NODE_WIDTH + COLUMN_GAP);
  };

  const place = (node: LayoutNode, depth: number, top: number): void => {
    const total = subtreeHeight(node);
    const box: Box = {
      id: node.id,
      x: xAtDepth(depth),
      y: top + (total - NODE_HEIGHT) / 2,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
    boxes.push(box);
    byId.set(node.id, box);

    let cursor = top;
    for (const child of childrenOf.get(node.id) ?? []) {
      place(child, depth + 1, cursor);
      cursor += subtreeHeight(child) + ROW_GAP;
    }
  };

  const chapters = childrenOf.get(null) ?? [];
  let cursor = 0;
  for (const chapter of chapters) {
    place(chapter, 1, cursor);
    cursor += subtreeHeight(chapter) + CHAPTER_GAP;
  }

  // 自定义坐标覆盖自动布局（只改位置，不改树序）。
  for (const node of nodes) {
    if (node.posX === null || node.posY === null) continue;
    const box = byId.get(node.id);
    if (!box) continue;
    box.x = node.posX;
    box.y = node.posY;
  }

  const autoChapterBoxes = chapters
    .map((chapter) => byId.get(chapter.id))
    .filter((box): box is Box => Boolean(box));
  const rootY =
    autoChapterBoxes.length > 0
      ? (autoChapterBoxes[0].y + autoChapterBoxes[autoChapterBoxes.length - 1].y) / 2
      : 0;
  const root: Box = { id: ROOT_ID, x: 0, y: rootY, width: ROOT_WIDTH, height: ROOT_HEIGHT };

  const edges: TreeEdge[] = [];
  const addEdge = (parent: Box, child: Box): void => {
    const x1 = parent.x + parent.width;
    const y1 = parent.y + parent.height / 2;
    const x2 = child.x;
    const y2 = child.y + child.height / 2;
    const dx = Math.max(48, Math.abs(x2 - x1) / 2);
    edges.push({
      key: `${parent.id}-${child.id}`,
      parentId: parent.id,
      childId: child.id,
      path: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
      midX: (x1 + x2) / 2,
      midY: (y1 + y2) / 2,
    });
  };

  for (const chapter of chapters) {
    const child = byId.get(chapter.id);
    if (child) addEdge(root, child);
  }
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const parent = byId.get(node.parentId);
    const child = byId.get(node.id);
    if (parent && child) addEdge(parent, child);
  }

  const all = [root, ...boxes];
  const minX = Math.min(...all.map((box) => box.x));
  const minY = Math.min(...all.map((box) => box.y));
  const maxX = Math.max(...all.map((box) => box.x + box.width));
  const maxY = Math.max(...all.map((box) => box.y + box.height));

  return {
    root,
    boxes,
    byId,
    edges,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
  };
}
