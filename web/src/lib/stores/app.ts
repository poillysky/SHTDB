// SHTDB 全局 store：只承载跨页面共享的会话级状态（服务信息 / 系统快照 / 事件流）。
// 各业务页面的列表与表单状态由对应 feature 自己管理，避免全局 store 无限膨胀。

'use client'

import { create } from 'zustand'
import { api } from '@/lib/api/client'
import { connectSse, frameEvent, frameVersion, shouldApply } from '@/lib/api/sse'
import type { InfoResponse, LogEvent, SystemView } from '@/lib/api/types'

/** 事件流最多保留的条数，防止长期运行内存无限增长。 */
const MAX_EVENTS = 500

interface AppState {
  info: InfoResponse | null
  sys: SystemView | null
  events: LogEvent[]

  sseState: 'idle' | 'connecting' | 'open' | 'retrying' | 'closed'
  sseDetail: string
  /** SSE 帧号，只用于丢弃过期帧。 */
  sseFrameVersion: number

  connect: () => void
  disconnect: () => void
  refreshAll: () => Promise<void>
  refreshInfo: () => Promise<void>
  refreshSystem: () => Promise<void>
  refreshEvents: (limit?: number) => Promise<void>
  clearEvents: () => Promise<void>
}

let eventsGen = 0
let infoGen = 0
let sysGen = 0
let stopSse: (() => void) | null = null

export const useAppStore = create<AppState>((set, get) => ({
  info: null,
  sys: null,
  events: [],

  sseState: 'idle',
  sseDetail: '',
  sseFrameVersion: 0,

  connect: () => {
    if (stopSse) return
    stopSse = connectSse({
      lastEventId: get().sseFrameVersion > 0 ? get().sseFrameVersion : undefined,
      onFrame: (frame) => {
        if (frame.event === 'snapshot') {
          const version = frameVersion(frame.data)
          if (version === null) return
          const cur = get().sseFrameVersion
          // 服务端重启后帧号可能回退，回退时直接把水位拉回来
          const next = version < cur ? version : shouldApply(version, cur) ? version : cur
          if (next !== cur) set({ sseFrameVersion: next })
          try {
            const parsed = JSON.parse(frame.data) as { events?: LogEvent[] }
            if (Array.isArray(parsed.events)) {
              set({ events: parsed.events.slice(-MAX_EVENTS) })
            }
          } catch {
            // 坏帧忽略
          }
          return
        }
        if (frame.event === 'event') {
          const ev = frameEvent(frame.data)
          if (!ev) return
          set((s) => ({ events: [...s.events, ev].slice(-MAX_EVENTS) }))
        }
      },
      onState: (state, detail) => set({ sseState: state, sseDetail: detail ?? '' }),
    })
  },

  disconnect: () => {
    stopSse?.()
    stopSse = null
    set({ sseState: 'closed', sseDetail: '' })
  },

  refreshAll: async () => {
    await Promise.allSettled([get().refreshEvents(), get().refreshInfo(), get().refreshSystem()])
  },

  refreshInfo: async () => {
    const my = ++infoGen
    const info = await api.info()
    if (my !== infoGen) return
    set({ info })
  },

  refreshSystem: async () => {
    const my = ++sysGen
    const sys = await api.system()
    if (my !== sysGen) return
    set({ sys })
  },

  refreshEvents: async (limit = 200) => {
    const my = ++eventsGen
    const out = await api.eventHistory(undefined, limit)
    if (my !== eventsGen) return
    set({ events: out.events.slice(-MAX_EVENTS), sseFrameVersion: out.last_seq })
  },

  clearEvents: async () => {
    await api.clearEvents()
    set({ events: [] })
  },
}))
