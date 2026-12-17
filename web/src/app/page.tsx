'use client';

import { useEffect } from 'react';
import { AppShell, TabProvider, TabPane } from '@/shell';
import { AppFrame } from '@/components/layout/AppFrame';
import { AuthGate } from '@/providers/AuthGate';
import { registerServiceWorker } from '@/lib/pwa';
import { useAppStore } from '@/lib/stores/app';
import { ResourcesScreen } from '@/features/resources/ResourcesScreen';
import { SourcesScreen } from '@/features/sources/SourcesScreen';
import { LogsScreen } from '@/features/logs/LogsScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';

/**
 * 业务启动：连 SSE + 拉首屏 + 定时刷新系统快照。
 *
 * AuthGate 保证未登录时这里根本不渲染，所以不需要判 token。
 *
 * # 为什么用挂载计数而不是单个定时器句柄
 *
 * StrictMode（dev）与 AuthGate 重建都会「先卸后挂」。若每个实例各自排一个
 * 「300ms 后断开」定时器，多个实例会覆盖同一个变量，被覆盖掉的那个定时器照样
 * 触发，把**刚建好的** SSE 关掉；此后没有任何路径再调 `connect()`。
 *
 * 计数放 `globalThis`：dev 的 Fast Refresh 会重新求值本模块，普通模块变量会被
 * 重置成 0，导致旧实例的清理把计数当成「已全部卸载」而误断。
 */
interface BootGuard {
  mounts: number;
  pending: number | null;
}

const bootGuard: BootGuard = ((
  globalThis as typeof globalThis & { __shtdbBootGuard?: BootGuard }
).__shtdbBootGuard ??= { mounts: 0, pending: null });

function BusinessBoot() {
  useEffect(() => {
    bootGuard.mounts += 1;
    // 重新挂载：取消上一次卸载排程的断开
    if (bootGuard.pending !== null) {
      window.clearTimeout(bootGuard.pending);
      bootGuard.pending = null;
    }
    const store = useAppStore.getState();
    store.connect();
    void store.refreshAll().catch(() => {
      // 首屏失败由各页面自己的错误态兜底；这里不打断壳层渲染
    });
    void store.refreshInfo().catch(() => undefined);
    void store.refreshSystem().catch(() => undefined);
    const timer = window.setInterval(() => {
      void useAppStore.getState().refreshSystem().catch(() => undefined);
    }, 12_000);
    return () => {
      window.clearInterval(timer);
      bootGuard.mounts = Math.max(0, bootGuard.mounts - 1);
      if (bootGuard.mounts > 0) return;
      bootGuard.pending = window.setTimeout(() => {
        bootGuard.pending = null;
        if (bootGuard.mounts === 0) useAppStore.getState().disconnect();
      }, 300);
    };
  }, []);
  return null;
}

export default function HomePage() {
  useEffect(() => {
    registerServiceWorker();
  }, []);

  return (
    <AuthGate>
      <AppFrame>
        <TabProvider>
          <BusinessBoot />
          <AppShell>
            <TabPane tab="/resources">
              <ResourcesScreen />
            </TabPane>
            <TabPane tab="/sources">
              <SourcesScreen />
            </TabPane>
            <TabPane tab="/logs">
              <LogsScreen />
            </TabPane>
            <TabPane tab="/settings">
              <SettingsScreen />
            </TabPane>
          </AppShell>
        </TabProvider>
      </AppFrame>
    </AuthGate>
  );
}
