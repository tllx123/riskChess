import {
  ALL_HAZARD_TAGS,
  HAZARD_EVENTS,
  HAZARD_TAG_META,
  SHOP_ITEMS,
  type HazardTag,
  type ItemDef,
} from '@risk-chess/shared';
import { Shield } from 'lucide-react';

/** 按危机大类聚合棋盘上会出现的对应事件图标与名称（全声明式派生） */
export const TAG_EVENTS_MAP: Record<HazardTag, Array<{ emoji: string; title: string }>> = (() => {
  const map = Object.fromEntries(
    ALL_HAZARD_TAGS.map((tag) => [tag, [] as Array<{ emoji: string; title: string }>])
  ) as Record<HazardTag, Array<{ emoji: string; title: string }>>;

  for (const ev of HAZARD_EVENTS) {
    const list = map[ev.tag];
    if (!list) continue;
    if (!list.some((item) => item.emoji === ev.emoji)) {
      list.push({ emoji: ev.emoji, title: ev.title });
    }
  }
  return map;
})();

/** 获取道具图标右下角迷你防御角标（竞速/整蛊类无防御作用则返回 null） */
export function getDefenseCornerIcon(item: ItemDef): { emoji: string; title: string } | null {
  if (item.countersTags && item.countersTags.length > 0) {
    const meta = HAZARD_TAG_META[item.countersTags[0]];
    if (meta) {
      return { emoji: meta.emoji, title: `防${meta.name}` };
    }
  }
  if (item.countersAnyHazard) {
    return { emoji: '🛡️', title: '防全部危机' };
  }
  switch (item.passiveKind) {
    case 'prevent_slide':
      return { emoji: '🛝', title: '防坠落滑梯' };
    case 'prevent_return_start':
      return { emoji: '↩️', title: '防飞回原点' };
    case 'insurance_payout':
      return { emoji: '💰', title: '遇险理赔' };
    case 'block_sabotage':
      return { emoji: '😈', title: '挡对手整蛊' };
    default:
      return null;
  }
}

/** 反向查询克制指定危机标签的专项防具 */
export function getCounterItemsForTag(tag: HazardTag): ItemDef[] {
  return SHOP_ITEMS.filter((item) => item.countersTags?.includes(tag));
}

interface ItemDefenseBadgesProps {
  item: ItemDef;
  variant?: 'full' | 'compact';
  className?: string;
}

/** 渲染道具具体防御对象与对应棋盘事件图标的直观徽章 */
export function ItemDefenseBadges({
  item,
  variant = 'full',
  className = '',
}: ItemDefenseBadgesProps) {
  const hasCounterTags = Boolean(item.countersTags && item.countersTags.length > 0);
  const hasAnyHazard = Boolean(item.countersAnyHazard);
  const hasPassive = Boolean(item.passiveKind);

  if (!hasCounterTags && !hasAnyHazard && !hasPassive) {
    return null;
  }

  if (variant === 'compact') {
    return (
      <div className={`flex flex-wrap items-center gap-1 ${className}`}>
        {item.countersTags?.map((tag) => {
          const meta = HAZARD_TAG_META[tag];
          const events = TAG_EVENTS_MAP[tag] ?? [];
          return (
            <span
              key={tag}
              className={`inline-flex flex-wrap items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${meta.pillClass}`}
            >
              <span className="whitespace-nowrap">
                🛡️防 {meta.emoji}
                {meta.name}
              </span>
              {events.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-0.5 rounded bg-white/75 px-1 py-0.5 text-[10px] leading-none">
                  {events.map((ev) => (
                    <span key={ev.emoji} title={ev.title}>
                      {ev.emoji}
                    </span>
                  ))}
                </span>
              )}
            </span>
          );
        })}

        {hasAnyHazard && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
            <span>🛡️防 全危机</span>
          </span>
        )}

        {item.passiveKind === 'prevent_slide' && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
            <span>🛡️防 🛝滑梯</span>
          </span>
        )}

        {item.passiveKind === 'prevent_return_start' && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-violet-300 bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
            <span>🛡️防 ↩️回原点</span>
          </span>
        )}

        {item.passiveKind === 'insurance_payout' && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
            <span>💰 ↩️/🛝赔{item.payoutAmount ?? 480}</span>
          </span>
        )}

        {item.passiveKind === 'block_sabotage' && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-fuchsia-300 bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-900">
            <span>🛡️挡 😈整蛊</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-200/80 bg-stone-50/90 px-2 py-1.5 ${className}`}
    >
      {/* 专项防护标签与对应棋盘事件图标 */}
      {item.countersTags?.map((tag) => {
        const meta = HAZARD_TAG_META[tag];
        const events = TAG_EVENTS_MAP[tag] ?? [];
        return (
          <div key={tag} className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold ${meta.pillClass}`}
            >
              <Shield className="h-3 w-3 shrink-0" />
              <span>
                防 {meta.emoji} {meta.name}
              </span>
            </span>
            {events.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-stone-500">
                <span className="font-semibold">对应格:</span>
                {events.map((ev) => (
                  <span
                    key={ev.emoji}
                    title={ev.title}
                    className="inline-flex h-5 w-5 items-center justify-center rounded border border-stone-200 bg-white text-xs shadow-2xs"
                  >
                    {ev.emoji}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* 万能应急防御（显示全部 8 类危机图标） */}
      {hasAnyHazard && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-900">
            <Shield className="h-3 w-3 shrink-0" />
            <span>防 全部危机</span>
          </span>
          <div className="flex flex-wrap items-center gap-0.5">
            {ALL_HAZARD_TAGS.map((tag) => {
              const meta = HAZARD_TAG_META[tag];
              return (
                <span
                  key={tag}
                  title={meta.name}
                  className="inline-flex h-5 w-5 items-center justify-center rounded border border-amber-200/80 bg-white text-[11px] shadow-2xs"
                >
                  {meta.emoji}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* 被动保命类型 */}
      {item.passiveKind === 'prevent_slide' && (
        <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-[11px] font-extrabold text-rose-800">
          <Shield className="h-3 w-3 shrink-0" />
          <span>防 🛝 坠落滑梯</span>
        </span>
      )}

      {item.passiveKind === 'prevent_return_start' && (
        <span className="inline-flex items-center gap-1 rounded-md border border-violet-300 bg-violet-100 px-1.5 py-0.5 text-[11px] font-extrabold text-violet-900">
          <Shield className="h-3 w-3 shrink-0" />
          <span>防 ↩️ 飞回原点</span>
        </span>
      )}

      {item.passiveKind === 'insurance_payout' && (
        <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-900">
          <span>💰 遇 ↩️回原点 / 🛝滑梯 赔+{item.payoutAmount ?? 480}金</span>
        </span>
      )}

      {item.passiveKind === 'block_sabotage' && (
        <span className="inline-flex items-center gap-1 rounded-md border border-fuchsia-300 bg-fuchsia-100 px-1.5 py-0.5 text-[11px] font-extrabold text-fuchsia-900">
          <Shield className="h-3 w-3 shrink-0" />
          <span>挡 😈 对手整蛊</span>
        </span>
      )}
    </div>
  );
}
