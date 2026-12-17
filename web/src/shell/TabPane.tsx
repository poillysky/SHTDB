'use client';

import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import type { TabRoute } from './TabContext';

/** 视口尺寸由 AppShell 测量后下发（布局测量与导航状态分开） */
export const TabPaneSizeContext = createContext<{
  width: number;
  height: number;
}>({ width: 0, height: 0 });

export function TabPane({
  tab,
  children,
}: {
  tab: TabRoute;
  children: ReactNode;
}) {
  const size = useContext(TabPaneSizeContext);
  const h = size.height;
  const w = size.width;

  return (
    <div
      className="overflow-hidden app-tab-pane"
      data-tab={tab}
      style={{
        height: h ? `${h}px` : '100%',
        /* 必须等于滚动容器 clientWidth；禁止 100vw（桌面预览会撑破） */
        width: w && w > 0 ? `${w}px` : '100%',
        flexGrow: 0,
        flexShrink: 0,
        flexBasis: w && w > 0 ? `${w}px` : '100%',
        maxWidth: w && w > 0 ? `${w}px` : '100%',
        boxSizing: 'border-box',
      }}
    >
      <div className="app-tab-pane__inner h-full w-full">
        {children}
      </div>
    </div>
  );
}
