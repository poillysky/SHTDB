'use client';

import { useRef, useEffect, useState } from 'react';
import {
  Database,
  Globe,
  ScrollText,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { HapticsProvider, useHaptics } from './HapticsProvider';
import { useTabNavigation, type TabRoute } from './TabContext';
import { TabPaneSizeContext } from './TabPane';

const NAV_ITEMS: { tab: TabRoute; label: string; icon: typeof Database }[] = [
  { tab: '/resources', label: '资源库', icon: Database },
  { tab: '/sources', label: '采集来源', icon: Globe },
  { tab: '/logs', label: '日志', icon: ScrollText },
  { tab: '/settings', label: '系统设置', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const tabCtx = useTabNavigation();
  const viewportRef = useRef<HTMLDivElement>(null);
  /** 视口尺寸：Tab 页与轨道位移都以此为准（预览框内 ≠ 100vw） */
  const [paneSize, setPaneSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPaneSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <HapticsProvider>
    {/*
      IMPORTANT: The nav MUST be inside this h-dvh flex-col container as a
      normal flex child (shrink-0), NOT position:fixed. On iOS standalone PWAs,
      position:fixed bottom-0 does not reach the actual screen bottom — it
      floats above the home indicator. Normal flex flow inside h-dvh pushes
      the nav to the true screen bottom.
    */}
    <div
      className="app-shell flex h-dvh flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--app-bg-solid, #f2f2f7)',
        backgroundImage: 'var(--app-bg)',
        height: 'var(--app-height, 100vh)',
        maxHeight: 'var(--app-height, 100vh)',
      }}
    >
      <div
        ref={viewportRef}
        className="app-tab-viewport flex-1 min-h-0 w-full"
      >
        <div
          className="app-tab-track"
          style={{
            transform:
              paneSize.width > 0
                ? `translate3d(-${tabCtx.scrollProgress * paneSize.width}px, 0, 0)`
                : `translate3d(-${(tabCtx.scrollProgress / NAV_ITEMS.length) * 100}%, 0, 0)`,
          }}
        >
          <TabPaneSizeContext.Provider value={paneSize}>
            {children}
          </TabPaneSizeContext.Provider>
        </div>
      </div>
      {/* Nav is a flex child (shrink-0) INSIDE the h-dvh container — not fixed */}
      <BottomNav navItems={NAV_ITEMS} tabCtx={tabCtx} />
    </div>
    </HapticsProvider>
  );
}

/* ─────────────────────────────────────────────
   Bottom nav — tap only, no swipe / drag switch

   CRITICAL: Uses shrink-0 in normal flex flow,
   NOT position:fixed.
   ───────────────────────────────────────────── */

interface BottomNavProps {
  navItems: typeof NAV_ITEMS;
  tabCtx: ReturnType<typeof useTabNavigation>;
}

function BottomNav({ navItems, tabCtx }: BottomNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const haptics = useHaptics();
  const prevActiveTab = useRef(tabCtx.activeTab);

  useEffect(() => {
    if (tabCtx.activeTab !== prevActiveTab.current) {
      prevActiveTab.current = tabCtx.activeTab;
      haptics.trigger('selection');
    }
  }, [tabCtx.activeTab, haptics]);

  return (
    <nav
      ref={navRef}
      className="app-tabbar"
      role="navigation"
      aria-label="主导航"
      style={{
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'var(--sab, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div className="app-tabbar__inner">
        {navItems.map(({ tab, label, icon: Icon }, index) => {
          const isActive = tabCtx.activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              data-tab-index={index}
              onClick={() => tabCtx.scrollToTab(tab)}
              className={cn(
                'app-tab-item',
                isActive && 'app-tab-item--active',
              )}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon aria-hidden strokeWidth={2} />
              <span className="leading-none">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
