import type {
  BiomeId,
  BoardBranch,
  BoardSlide,
  GameConfig,
  HazardTag,
  MapNode,
  SlideDensity,
  TileType,
} from '../types.js';
import { HAZARD_EVENTS } from './hazards.config.js';
import { BIOME_META, BOARD_HEIGHT, BOARD_WIDTH } from './theme.config.js';

export { BOARD_WIDTH, BOARD_HEIGHT };

/** 不同滑梯密度对应的滑梯/捷径数量声明 */
const SLIDE_COUNT_BY_BOARD: Record<
  40 | 60 | 80,
  Record<SlideDensity, { slidesDown: number; shortcutsUp: number }>
> = {
  40: {
    low: { slidesDown: 2, shortcutsUp: 1 },
    medium: { slidesDown: 3, shortcutsUp: 1 },
    high: { slidesDown: 5, shortcutsUp: 2 },
  },
  60: {
    low: { slidesDown: 2, shortcutsUp: 1 },
    medium: { slidesDown: 4, shortcutsUp: 2 },
    high: { slidesDown: 6, shortcutsUp: 3 },
  },
  80: {
    low: { slidesDown: 3, shortcutsUp: 1 },
    medium: { slidesDown: 5, shortcutsUp: 2 },
    high: { slidesDown: 8, shortcutsUp: 3 },
  },
};

/** 不同棋盘长度对应的秘境险道岔路锚点（确保起汇在同一水平直线段且跨距宽敞） */
const BRANCH_SPECS_BY_BOARD: Record<
  40 | 60 | 80,
  Array<{ entryIndex: number; mergeIndex: number; name: string }>
> = {
  40: [{ entryIndex: 11, mergeIndex: 18, name: '赤焰裂谷近道' }],
  60: [
    { entryIndex: 13, mergeIndex: 20, name: '幽沼秘境近道' },
    { entryIndex: 37, mergeIndex: 44, name: '霜脊悬崖近道' },
  ],
  80: [
    { entryIndex: 15, mergeIndex: 23, name: '秘林捷径险道' },
    { entryIndex: 43, mergeIndex: 51, name: '星陨深渊近道' },
  ],
};

/** 确定性伪随机数生成器（便于种子复现与测试） */
function createRng(seed: number) {
  let state = (seed >>> 0) || 1337;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** 依据格位序号计算所属 5 大奇幻地貌 */
export function getBiomeForIndex(index: number, totalCount: number): BiomeId {
  const ratio = index / Math.max(1, totalCount - 1);
  if (ratio < 0.2) return 'emerald';
  if (ratio < 0.4) return 'abyss';
  if (ratio < 0.62) return 'volcano';
  if (ratio < 0.82) return 'glacier';
  return 'astral';
}

/** 根据总格数生成平滑的蛇形探险路线画布坐标 */
function computeSerpentineCoords(totalCount: number): Array<{ x: number; y: number }> {
  const rows = totalCount === 40 ? 4 : totalCount === 60 ? 5 : 6;
  const cols = Math.ceil(totalCount / rows);
  const padX = 140;
  const padY = 130;
  const usableW = BOARD_WIDTH - padX * 2;
  const usableH = BOARD_HEIGHT - padY * 2;
  const stepX = cols > 1 ? usableW / (cols - 1) : 0;
  const stepY = rows > 1 ? usableH / (rows - 1) : 0;

  const coords: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < totalCount; i++) {
    const rowFromBottom = Math.floor(i / cols);
    const colInRow = i % cols;
    // 奇数行从右向左蛇形折返，从左下角起点攀登至上方终点
    const isReverse = rowFromBottom % 2 === 1;
    const col = isReverse ? cols - 1 - colInRow : colInRow;
    const row = rows - 1 - rowFromBottom;
    // 略微加入波浪起伏使古卷路线更有冒险动感
    const waveY = Math.sin(col * 0.7 + rowFromBottom * 1.1) * 14;
    coords.push({
      x: Math.round(padX + col * stepX),
      y: Math.round(padY + row * stepY + waveY),
    });
  }
  return coords;
}

/** 结合地貌优先选择合适星级与 4 大核心标签的意外事件 */
function pickHazardForNode(
  index: number,
  totalCount: number,
  biome: BiomeId,
  rng: () => number,
  forcedMinDanger?: 1 | 2 | 3,
  excludeTag?: HazardTag
): string {
  const progress = index / Math.max(1, totalCount - 1);
  const preferredTagsByBiome: Record<BiomeId, HazardTag[]> = {
    emerald: ['toxic', 'ambush', 'terrain', 'elemental'],
    abyss: ['elemental', 'toxic', 'ambush'],
    volcano: ['elemental', 'terrain', 'ambush'],
    glacier: ['terrain', 'elemental', 'toxic'],
    astral: ['toxic', 'elemental', 'ambush', 'terrain'],
  };
  const preferredTags = preferredTagsByBiome[biome];
  const minDanger = forcedMinDanger ?? (progress < 0.25 ? 1 : progress < 0.7 ? 1 : 2);
  const maxDanger = progress < 0.28 && !forcedMinDanger ? 2 : 3;

  const baseCandidates = HAZARD_EVENTS.filter(
    (h) =>
      h.dangerLevel >= minDanger &&
      h.dangerLevel <= maxDanger &&
      (!excludeTag || h.tag !== excludeTag)
  );
  const preferredCandidates = baseCandidates.filter((h) =>
    rng() < 0.72 ? preferredTags.includes(h.tag) : true
  );
  const pool =
    preferredCandidates.length > 0
      ? preferredCandidates
      : baseCandidates.length > 0
      ? baseCandidates
      : HAZARD_EVENTS;
  return pool[Math.floor(rng() * pool.length)].id;
}

/** 生成完整秘境探险棋盘（支持动态随机、确定性种子与秘境险道岔路） */
export function generateBoard(
  config: Pick<
    GameConfig,
    | 'boardLength'
    | 'dynamicMap'
    | 'slideDensity'
    | 'enableShortcuts'
    | 'hazardVisibility'
    | 'enableRiskBranches'
  >,
  seed?: number
): { nodes: MapNode[]; slides: BoardSlide[]; branches: BoardBranch[]; finishIndex: number } {
  const totalCount = config.boardLength;
  const finishIndex = totalCount - 1;
  const effectiveSeed = config.dynamicMap
    ? seed ?? Math.floor(Math.random() * 1_000_000_000)
    : 20261217 + totalCount;
  const rng = createRng(effectiveSeed);
  const coords = computeSerpentineCoords(totalCount);

  // 初始化主干道待定类型数组
  const types: TileType[] = new Array(totalCount).fill('hazard');
  types[0] = 'start';
  types[finishIndex] = 'finish';

  // 若开启险道岔路，先锁定入口/汇合点并保护岔路区间不被滑梯交叉打结
  const branchSpecs = config.enableRiskBranches ? BRANCH_SPECS_BY_BOARD[totalCount] : [];
  const protectedFromSlide = new Set<number>([0, finishIndex]);
  for (const spec of branchSpecs) {
    for (let k = spec.entryIndex; k <= spec.mergeIndex; k++) {
      protectedFromSlide.add(k);
    }
  }

  // 均匀放置沿途商店（避开岔路入口与汇合点）
  const shopRatios =
    totalCount === 40
      ? [0.23, 0.56, 0.82]
      : totalCount === 60
      ? [0.18, 0.42, 0.63, 0.86]
      : [0.15, 0.35, 0.52, 0.72, 0.87];
  for (const r of shopRatios) {
    let idx = Math.max(2, Math.min(totalCount - 3, Math.round(r * finishIndex)));
    while (protectedFromSlide.has(idx) && idx < totalCount - 3) idx++;
    if (!protectedFromSlide.has(idx) || branchSpecs.every((b) => b.entryIndex !== idx && b.mergeIndex !== idx)) {
      types[idx] = 'shop';
    }
  }

  // 放置安全营地（用于 checkpoint 复活模式、贪心连掷与喘息点）
  const checkpointRatios = totalCount === 40 ? [0.22, 0.7] : [0.2, 0.52, 0.78];
  for (const r of checkpointRatios) {
    let idx = Math.round(r * finishIndex);
    while ((types[idx] !== 'hazard' || protectedFromSlide.has(idx)) && idx < totalCount - 2) idx++;
    if (types[idx] === 'hazard') types[idx] = 'checkpoint';
  }

  // 放置宝箱格与奇遇格
  const treasureCount = totalCount === 40 ? 5 : totalCount === 60 ? 7 : 9;
  const fateCount = totalCount === 40 ? 4 : totalCount === 60 ? 6 : 8;

  const availableIndices = (): number[] => {
    const list: number[] = [];
    for (let i = 2; i < totalCount - 2; i++) {
      if (types[i] === 'hazard' && !protectedFromSlide.has(i)) list.push(i);
    }
    return list;
  };

  const placeSpread = (tileType: TileType, count: number) => {
    const step = (totalCount - 4) / (count + 1);
    for (let k = 1; k <= count; k++) {
      const target = Math.round(2 + step * k + (rng() - 0.5) * 3);
      const candidates = availableIndices();
      if (candidates.length === 0) break;
      let best = candidates[0];
      let bestDist = Math.abs(best - target);
      for (const c of candidates) {
        const d = Math.abs(c - target);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }
      types[best] = tileType;
    }
  };

  placeSpread('treasure', treasureCount);
  placeSpread('fate', fateCount);

  // 规划坠落滑梯与正向捷径飞线（全部避开岔路区间，确保拓扑绝对无环）
  const slidePlan = SLIDE_COUNT_BY_BOARD[totalCount][config.slideDensity];
  const slides: BoardSlide[] = [];
  const occupiedTargets = new Set<number>(protectedFromSlide);
  const slideTargetMap = new Map<number, { targetIndex: number; slideId: string }>();

  const minDrop = Math.max(5, Math.round(totalCount * 0.1));
  const maxDrop = Math.max(10, Math.round(totalCount * 0.22));
  const hasNearbySlideStart = (candidateIdx: number) => {
    for (const existingFrom of slideTargetMap.keys()) {
      if (Math.abs(existingFrom - candidateIdx) < 2) return true;
    }
    return false;
  };

  let attempts = 0;
  let downPlaced = 0;
  while (downPlaced < slidePlan.slidesDown && attempts < 360) {
    attempts++;
    const fromIdx =
      Math.floor(rng() * (totalCount - 6 - Math.max(8, Math.round(totalCount * 0.18)))) +
      Math.max(8, Math.round(totalCount * 0.18));
    if (types[fromIdx] !== 'hazard' || occupiedTargets.has(fromIdx)) continue;
    if (hasNearbySlideStart(fromIdx)) continue;
    if (fromIdx >= finishIndex) continue;

    const drop = minDrop + Math.floor(rng() * (maxDrop - minDrop + 1));
    const toIdx = Math.max(2, fromIdx - drop);
    if (
      types[toIdx] === 'slide_down' ||
      types[toIdx] === 'shortcut_up' ||
      protectedFromSlide.has(toIdx) ||
      toIdx === fromIdx
    ) {
      continue;
    }

    const slideId = `slide_down_${downPlaced + 1}`;
    types[fromIdx] = 'slide_down';
    occupiedTargets.add(toIdx);
    slideTargetMap.set(fromIdx, { targetIndex: toIdx, slideId });
    slides.push({
      id: slideId,
      kind: 'slide_down',
      fromIndex: fromIdx,
      toIndex: toIdx,
      label: `坠落滑道 ${fromIdx}→${toIdx}`,
    });
    downPlaced++;
  }

  if (config.enableShortcuts) {
    let upAttempts = 0;
    let upPlaced = 0;
    const minJump = Math.max(4, Math.round(totalCount * 0.08));
    const maxJump = Math.max(8, Math.round(totalCount * 0.16));
    while (upPlaced < slidePlan.shortcutsUp && upAttempts < 280) {
      upAttempts++;
      const fromIdx = 3 + Math.floor(rng() * Math.max(4, totalCount - 16));
      if (types[fromIdx] !== 'hazard' || occupiedTargets.has(fromIdx)) continue;
      if (hasNearbySlideStart(fromIdx)) continue;
      const jump = minJump + Math.floor(rng() * (maxJump - minJump + 1));
      const toIdx = Math.min(totalCount - 3, fromIdx + jump);
      if (
        toIdx <= fromIdx + 3 ||
        types[toIdx] === 'slide_down' ||
        types[toIdx] === 'shortcut_up' ||
        protectedFromSlide.has(toIdx)
      ) {
        continue;
      }

      const slideId = `shortcut_up_${upPlaced + 1}`;
      types[fromIdx] = 'shortcut_up';
      occupiedTargets.add(toIdx);
      slideTargetMap.set(fromIdx, { targetIndex: toIdx, slideId });
      slides.push({
        id: slideId,
        kind: 'shortcut_up',
        fromIndex: fromIdx,
        toIndex: toIdx,
        label: `风洞捷径 ${fromIdx}→${toIdx}`,
      });
      upPlaced++;
    }
  }

  // 组装主干道地图节点
  const nodes: MapNode[] = coords.map((pt, index) => {
    const type = types[index];
    const biome = getBiomeForIndex(index, totalCount);
    const biomeName = BIOME_META[biome].name;
    const slideInfo = slideTargetMap.get(index);

    let name = `${biomeName}·第${index}区`;
    if (type === 'start') name = '探险起点营地';
    else if (type === 'finish') name = '星陨荣耀终点';
    else if (type === 'shop') name = index > totalCount * 0.75 ? '终途黑市商栈' : '秘境补给商栈';
    else if (type === 'treasure') name = '远古探险宝箱';
    else if (type === 'checkpoint') name = '安全营地篝火';
    else if (type === 'fate') name = '星象奇遇祭坛';
    else if (type === 'slide_down') name = '危崖滑道';
    else if (type === 'shortcut_up') name = '风洞索道';

    const hazardId =
      type === 'hazard' ? pickHazardForNode(index, totalCount, biome, rng) : undefined;

    if (type === 'hazard' && hazardId) {
      const ev = HAZARD_EVENTS.find((item) => item.id === hazardId);
      if (ev) name = ev.title;
    }

    return {
      index,
      id: `node_${index}`,
      type,
      biome,
      name,
      x: pt.x,
      y: pt.y,
      nextIndex: index < finishIndex ? index + 1 : undefined,
      prevIndex: index > 0 ? index - 1 : undefined,
      progressRank: index,
      hazardId,
      slideTargetIndex: slideInfo?.targetIndex,
      slideId: slideInfo?.slideId,
      treasureCash:
        type === 'treasure'
          ? 160 + Math.floor(rng() * 5) * 35 + Math.round((index / totalCount) * 100)
          : undefined,
      revealed: type !== 'hazard' || config.hazardVisibility === 'open',
      trap: null,
    };
  });

  // 生成秘境险道岔路（3 格高危高回报近道，错开 Y 轴零重叠）
  const branches: BoardBranch[] = [];
  const mainShiftY = totalCount >= 80 ? 48 : 58;
  const branchShiftY = totalCount >= 80 ? 56 : 68;

  branchSpecs.forEach((spec, bIdx) => {
    const entryNode = nodes[spec.entryIndex];
    const mergeNode = nodes[spec.mergeIndex];
    if (!entryNode || !mergeNode) return;

    const branchId = `branch_${bIdx + 1}`;
    entryNode.branchEntryId = branchId;

    // 岔路入口前后格主路节点保持较友好类型，突出主路安稳 vs 险道刺激的博弈感
    for (let m = spec.entryIndex + 1; m < spec.mergeIndex; m++) {
      const mNode = nodes[m];
      mNode.y = Math.round(Math.max(76, Math.min(BOARD_HEIGHT - 76, mNode.y + mainShiftY)));
      if (m === spec.entryIndex + 2) {
        mNode.type = 'treasure';
        mNode.name = '大道补给箱';
        mNode.hazardId = undefined;
        mNode.treasureCash = 150;
        mNode.revealed = true;
      } else if (m === spec.mergeIndex - 2) {
        mNode.type = 'checkpoint';
        mNode.name = '大道安全营地';
        mNode.hazardId = undefined;
        mNode.revealed = true;
      }
    }

    const baseIdx = nodes.length;
    const branchNodeIndices = [baseIdx, baseIdx + 1, baseIdx + 2];
    const spanSteps = spec.mergeIndex - spec.entryIndex;
    // 走险道需经过 3 格后再踏入汇合点（4 步完成，对比主路 spanSteps 步）
    const savedSteps = Math.max(2, spanSteps - 4);
    const biome = entryNode.biome;

    const branchSpecsList: Array<{ kind: 'hazard' | 'treasure'; forcedDanger?: 2 | 3 }> = [
      { kind: 'hazard', forcedDanger: 3 },
      { kind: 'treasure' },
      { kind: 'hazard', forcedDanger: 3 },
    ];

    // 记录第一处险道危机的系别，确保两格暗雷尽量不同系，防止单件防具轻松通吃
    let firstBranchHazardTag: HazardTag | undefined;

    branchSpecsList.forEach((item, k) => {
      const nodeIdx = baseIdx + k;
      const t = (k + 1) / 4;
      const bx = Math.round(entryNode.x + (mergeNode.x - entryNode.x) * t);
      const by = Math.round(
        Math.max(76, Math.min(BOARD_HEIGHT - 76, entryNode.y + (mergeNode.y - entryNode.y) * t - branchShiftY))
      );

      let name = '险道秘境宝箱';
      let hazardId: string | undefined;
      let treasureCash: number | undefined;
      if (item.kind === 'hazard') {
        hazardId = pickHazardForNode(
          spec.entryIndex + k + 1,
          totalCount,
          biome,
          rng,
          item.forcedDanger,
          firstBranchHazardTag
        );
        const ev = HAZARD_EVENTS.find((e) => e.id === hazardId);
        if (ev) {
          name = ev.title;
          if (!firstBranchHazardTag) firstBranchHazardTag = ev.tag;
        } else {
          name = '险道伏击';
        }
      } else {
        treasureCash = 420 + Math.round((spec.entryIndex / totalCount) * 100);
      }

      nodes.push({
        index: nodeIdx,
        id: `node_branch_${bIdx + 1}_${k + 1}`,
        type: item.kind,
        biome,
        name,
        x: bx,
        y: by,
        prevIndex: k === 0 ? spec.entryIndex : nodeIdx - 1,
        nextIndex: k === 2 ? spec.mergeIndex : nodeIdx + 1,
        progressRank: Number((spec.entryIndex + t * spanSteps).toFixed(2)),
        isRiskBranch: true,
        branchId,
        hazardId,
        treasureCash,
        // 险道危机即使在明牌局中也作为未知暗雷隐藏系别，踩中瞬间才揭晓
        revealed: item.kind !== 'hazard',
        trap: null,
      });
    });

    branches.push({
      id: branchId,
      name: spec.name,
      entryIndex: spec.entryIndex,
      mergeIndex: spec.mergeIndex,
      nodeIndices: branchNodeIndices,
      savedSteps,
    });
  });

  return { nodes, slides, branches, finishIndex };
}
