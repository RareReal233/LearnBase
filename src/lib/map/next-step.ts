/**
 * 学习地图的解锁与「下一步」共享口径（/map 与 /overview 共用）。
 *
 * - 每章一个分区，章内以「节」为轨道：轨道 = [节, ...其下小节] 的纵向序列；
 * - 每条轨道第一个节点默认解锁，上一节点 done_by_user 勾选后下一节点解锁；
 * - 章与章之间互不锁；自由模式忽略全部锁；
 * - 下一步 = 按章、按轨道顺序，找到的第一条轨道中最靠上的「未完成且已解锁」节点。
 */

export type StepNode = {
  id: number;
  parentId: number | null;
  level: 'chapter' | 'section' | 'subsection';
  ordinal: number;
  title: string;
  doneByUser: boolean;
};

export type Track<T extends StepNode> = {
  section: T | null;
  nodes: T[];
};

export type Zone<T extends StepNode> = {
  chapter: T;
  tracks: Array<Track<T>>;
};

export type UnlockInfo = {
  locked: boolean;
  previousTitle: string | null;
};

export type NextStep<T extends StepNode> = {
  node: T;
  chapter: T;
  previousTitle: string | null;
};

function byOrdinal<T extends StepNode>(nodes: T[]): T[] {
  return [...nodes].sort((a, b) => a.ordinal - b.ordinal || a.id - b.id);
}

/** 按章 → 轨道（节）→ 节点（节/小节）构建分区结构。 */
export function buildZones<T extends StepNode>(nodes: T[]): Zone<T>[] {
  const chapters = byOrdinal(nodes.filter((node) => node.level === 'chapter'));

  return chapters.map((chapter) => {
    const sections = byOrdinal(nodes.filter((node) => node.parentId === chapter.id));
    if (sections.length === 0) {
      return { chapter, tracks: [{ section: null, nodes: [chapter] }] };
    }

    return {
      chapter,
      tracks: sections.map((section) => ({
        section,
        nodes: [section, ...byOrdinal(nodes.filter((node) => node.parentId === section.id))],
      })),
    };
  });
}

/** 推导每个节点的锁定状态；locked 只作引导，不拦截进入。 */
export function computeLocks<T extends StepNode>(
  nodes: T[],
  freeMode: boolean,
): Map<number, UnlockInfo> {
  const result = new Map<number, UnlockInfo>();

  for (const zone of buildZones(nodes)) {
    for (const track of zone.tracks) {
      track.nodes.forEach((node, index) => {
        if (freeMode || index === 0) {
          result.set(node.id, { locked: false, previousTitle: null });
          return;
        }
        const previous = track.nodes[index - 1];
        result.set(node.id, {
          locked: !previous.doneByUser,
          previousTitle: previous.doneByUser ? null : previous.title,
        });
      });
    }
  }

  return result;
}

/** 每条轨道最上面的「未完成且已解锁」节点；自由模式只看未完成。 */
export function nextStepForMap<T extends StepNode>(
  nodes: T[],
  freeMode = false,
): NextStep<T> | null {
  const locks = computeLocks(nodes, freeMode);

  for (const zone of buildZones(nodes)) {
    for (const track of zone.tracks) {
      for (const node of track.nodes) {
        const info = locks.get(node.id);
        if (!info || info.locked) break;
        if (node.doneByUser) continue;
        return {
          node,
          chapter: zone.chapter,
          previousTitle: info.previousTitle,
        };
      }
    }
  }

  return null;
}

/** 「第 1 章 · 绪论」形式的区块标题。 */
export function chapterLabel(title: string, index: number): string {
  const match = /^第\s*([一二三四五六七八九十百零〇\d]+)\s*章\s*(.*)$/.exec(title.trim());
  if (match) {
    return `第 ${match[1]} 章${match[2] ? ` · ${match[2]}` : ''}`;
  }
  return `第 ${index + 1} 章 · ${title}`;
}
