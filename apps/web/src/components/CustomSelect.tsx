import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';

export interface CustomSelectOption<T extends string | number> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
}

export interface CustomSelectProps<T extends string | number> {
  value: T;
  options: Array<CustomSelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** 移动端底部抽屉顶部标题 */
  title?: string;
  /** md 用于规则台，sm 用于排行榜等紧凑筛选条 */
  size?: 'sm' | 'md';
  className?: string;
}

interface DropdownRect {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  openUpward: boolean;
}

/**
 * 跨端自定义选择器：
 * - 移动端（< 640px）弹出带抓手条与大热区选项卡片的底部抽屉（Bottom Sheet）
 * - 桌面端弹出贴合按钮定位的暖金羊皮纸风格悬浮菜单
 */
export function CustomSelect<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
  title = '请选择',
  size = 'md',
  className = '',
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [dropdownRect, setDropdownRect] = useState<DropdownRect | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const activeOption = options.find((opt) => opt.value === value) ?? options[0];
  const hasDescription = options.some((opt) => Boolean(opt.description));

  const computeDesktopRect = (): DropdownRect | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const edgeGap = 12;

    const minTargetWidth = Math.max(rect.width, hasDescription ? 260 : 160);
    const maxAllowedWidth = Math.max(160, viewportW - edgeGap * 2);
    const minWidth = Math.min(minTargetWidth, maxAllowedWidth);
    const clampedLeft = Math.max(
      edgeGap,
      Math.min(rect.left, viewportW - minWidth - edgeGap)
    );

    const spaceBelow = viewportH - rect.bottom - edgeGap;
    const spaceAbove = rect.top - edgeGap;
    const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(160, Math.min(320, availableHeight - 6));

    return openUpward
      ? {
          bottom: viewportH - rect.top + 6,
          left: clampedLeft,
          minWidth,
          maxWidth: maxAllowedWidth,
          maxHeight,
          openUpward: true,
        }
      : {
          top: rect.bottom + 6,
          left: clampedLeft,
          minWidth,
          maxWidth: maxAllowedWidth,
          maxHeight,
          openUpward: false,
        };
  };

  const handleToggle = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    const mobileMatch = window.matchMedia('(max-width: 639px)').matches;
    setIsMobile(mobileMatch);
    if (!mobileMatch) {
      setDropdownRect(computeDesktopRect());
    }
    setOpen(true);
  };

  // 打开时同步键盘 Esc、桌面端点击外部/缩放关闭，以及移动端背景滚动锁定
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    if (isMobile) {
      document.body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (isMobile) return;
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleResize = () => {
      const mobileNow = window.matchMedia('(max-width: 639px)').matches;
      if (mobileNow !== isMobile) {
        setOpen(false);
        return;
      }
      if (!mobileNow) {
        setDropdownRect(computeDesktopRect());
      }
    };

    const handleScroll = (e: Event) => {
      if (isMobile) return;
      const target = e.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      setOpen(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      if (isMobile) {
        document.body.style.overflow = prevOverflow;
      }
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isMobile]);

  const handleSelect = (nextValue: T) => {
    if (nextValue !== value) {
      onChange(nextValue);
    }
    setOpen(false);
  };

  const triggerClass =
    size === 'sm'
      ? `inline-flex min-h-[30px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1 text-left text-xs font-bold transition ${
          disabled
            ? 'cursor-default border-stone-200 bg-stone-100/80 text-stone-500'
            : open
            ? 'cursor-pointer border-amber-500 bg-white text-stone-900 ring-2 ring-amber-400/35'
            : 'cursor-pointer border-amber-900/20 bg-white text-stone-700 hover:border-amber-500'
        }`
      : `flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold shadow-2xs transition ${
          disabled
            ? 'cursor-default border-stone-200 bg-stone-100/80 text-stone-500'
            : open
            ? 'cursor-pointer border-amber-500 bg-white text-stone-900 ring-2 ring-amber-400/35'
            : 'cursor-pointer border-amber-900/18 bg-gradient-to-b from-white to-amber-50/55 text-stone-800 hover:border-amber-500/70 hover:bg-amber-50/70 active:scale-[0.99]'
        }`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleToggle}
        className={`${triggerClass} ${className}`}
      >
        <span className="truncate">{activeOption?.label ?? ''}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
            disabled
              ? 'text-stone-400 opacity-50'
              : open
              ? 'rotate-180 text-amber-600'
              : 'text-amber-700/75'
          }`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          isMobile ? (
            <div
              className="fixed inset-0 z-[90] flex items-end bg-stone-950/50 backdrop-blur-[2px]"
              onClick={() => setOpen(false)}
            >
              <div
                ref={panelRef}
                role="listbox"
                aria-label={title}
                onClick={(e) => e.stopPropagation()}
                className="animate-sheet-up flex max-h-[75dvh] w-full flex-col rounded-t-3xl border-t-2 border-amber-500/40 bg-[#FCF8EE] shadow-2xl"
              >
                {/* 顶部居中抓手条 */}
                <div className="flex justify-center pt-2.5 pb-1">
                  <span className="h-1 w-10 rounded-full bg-amber-900/20" />
                </div>

                {/* 抽屉标题栏 */}
                <div className="flex items-center justify-between border-b border-amber-900/10 px-4 pb-3 pt-1">
                  <h4 className="text-sm font-black text-stone-900">{title}</h4>
                  <button
                    type="button"
                    aria-label="关闭选择面板"
                    onClick={() => setOpen(false)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-amber-900/10 text-stone-600 transition hover:bg-amber-900/15 active:scale-95"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* 选项卡片滚动区 */}
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  {options.map((opt) => {
                    const selected = opt.value === value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleSelect(opt.value)}
                        className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                          selected
                            ? 'border-amber-500 bg-amber-100/75 text-amber-950 shadow-2xs'
                            : 'border-stone-200/90 bg-white text-stone-800 active:bg-amber-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-sm font-extrabold">
                            <span className="truncate">{opt.label}</span>
                            {opt.badge && (
                              <span className="shrink-0 rounded-md bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          {opt.description && (
                            <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
                              {opt.description}
                            </p>
                          )}
                        </div>

                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                            selected
                              ? 'bg-amber-500 text-white shadow-2xs'
                              : 'border border-stone-200 bg-stone-50 text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            dropdownRect && (
              <div
                ref={panelRef}
                role="listbox"
                aria-label={title}
                style={{
                  position: 'fixed',
                  top: dropdownRect.top,
                  bottom: dropdownRect.bottom,
                  left: dropdownRect.left,
                  minWidth: dropdownRect.minWidth,
                  maxWidth: dropdownRect.maxWidth,
                  maxHeight: dropdownRect.maxHeight,
                  transformOrigin: dropdownRect.openUpward ? 'bottom center' : 'top center',
                }}
                className="animate-dropdown-pop z-[90] overflow-y-auto rounded-2xl border border-amber-900/20 bg-[#FFFDF8] p-1.5 shadow-xl ring-1 ring-amber-900/5"
              >
                <div className="space-y-0.5">
                  {options.map((opt) => {
                    const selected = opt.value === value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleSelect(opt.value)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                          selected
                            ? 'bg-amber-100/85 text-amber-950'
                            : 'text-stone-800 hover:bg-amber-50/80'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-bold">
                            <span className="truncate">{opt.label}</span>
                            {opt.badge && (
                              <span className="shrink-0 rounded bg-amber-200/75 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          {opt.description && (
                            <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
                              {opt.description}
                            </p>
                          )}
                        </div>
                        {selected && (
                          <Check className="h-4 w-4 shrink-0 text-amber-600 stroke-[2.5]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          ),
          document.body
        )}
    </>
  );
}
