// SSE 客户端（`/api/events`）。
//
// # 为什么自己实现而不是直接用 `EventSource`
//
// `EventSource` 有三个硬伤：
// 1. **无法设置请求头**：只能把 token 塞 query，重连节奏也不可控。
// 2. **`Last-Event-ID` 只在浏览器内部维护**：页面刷新后丢水位线。
// 3. **无法区分「网络断了」与「服务端 401」**：前者要重连、后者要跳登录页。
//
// 所以这里用 `fetch` + `ReadableStream` 手写解析器。SSE 帧格式很简单：
// `field: value\n` 若干行，空行结束一帧。

import type { LogEvent } from './types'
import { getToken, setToken } from './client'

/** 一次 SSE 帧。 */
interface SseFrame {
  event: string
  data: string
  id?: string
}

/** 连接状态。 */
type SseState = 'idle' | 'connecting' | 'open' | 'retrying' | 'closed'

interface SseOptions {
  /** 从该 `seq` 之后补发（`Last-Event-ID`）。 */
  lastEventId?: number
  onFrame: (frame: SseFrame) => void
  onState?: (state: SseState, detail?: string) => void
}

/** 退避：3s 起，指数增长，封顶 60s。 */
function reconnectDelayMs(attempt: number): number {
  const base = 3000
  const cap = 60000
  const shift = Math.min(Math.max(attempt, 0), 5)
  return Math.min(base * 2 ** shift, cap)
}

/**
 * 心跳看门狗：超过该时长没收到**任何**帧就主动断开重连。
 *
 * 断链经过代理或对端被强杀时，常见形态是「流既不结束也不抛错」，
 * `reader.read()` 永远挂住。后端心跳 15s 一次，这里留两次余量。
 */
const WATCHDOG_MS = 30_000

/** 看门狗检查粒度：比超时小一个数量级即可，不必每帧对表。 */
const WATCHDOG_TICK_MS = 5_000

/** 解析一帧文本（可能含多行 `data:`）。 */
function parseFrame(raw: string): SseFrame | null {
  const frame: SseFrame = { event: 'message', data: '' }
  const dataLines: string[] = []
  let seen = false
  for (const line of raw.split('\n')) {
    if (!line) continue
    if (line.startsWith(':')) continue // 注释/心跳
    const idx = line.indexOf(':')
    const field = idx === -1 ? line : line.slice(0, idx)
    let value = idx === -1 ? '' : line.slice(idx + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    seen = true
    switch (field) {
      case 'event':
        frame.event = value
        break
      case 'data':
        dataLines.push(value)
        break
      case 'id':
        frame.id = value
        break
      default:
        break
    }
  }
  if (!seen) return null
  frame.data = dataLines.join('\n')
  return frame
}

/** 增量帧的版本合并规则：`incoming.version <= local.version` 丢弃。 */
export function shouldApply(incoming: number, local: number): boolean {
  return incoming > local
}

/** 从 `snapshot` 帧里取版本号。 */
export function frameVersion(data: string): number | null {
  try {
    const parsed = JSON.parse(data) as { version?: number }
    return typeof parsed.version === 'number' ? parsed.version : null
  } catch {
    return null
  }
}

/** 从 `event` 帧里取 `LogEvent`。 */
export function frameEvent(data: string): LogEvent | null {
  try {
    const parsed = JSON.parse(data) as LogEvent
    return typeof parsed.seq === 'number' ? parsed : null
  } catch {
    return null
  }
}

/**
 * 建立一个可重连的 SSE 连接。
 *
 * 返回 `close()`：调用后不再重连。**重连由本函数负责**，调用方只管消费帧。
 */
export function connectSse(opts: SseOptions): () => void {
  let closed = false
  let attempt = 0
  let controller: AbortController | null = null
  let cursor = opts.lastEventId
  /** 最近一次收到字节的时刻（看门狗判据）。 */
  let lastFrameAt = 0
  /** 本次断开是否由看门狗主动触发（决定 catch 里是否要重连）。 */
  let timedOut = false
  let watchdog: ReturnType<typeof setInterval> | null = null

  const setState = (s: SseState, detail?: string) => opts.onState?.(s, detail)

  const stopWatchdog = (): void => {
    if (watchdog !== null) {
      clearInterval(watchdog)
      watchdog = null
    }
  }

  const startWatchdog = (): void => {
    stopWatchdog()
    lastFrameAt = Date.now()
    watchdog = setInterval(() => {
      if (closed || Date.now() - lastFrameAt < WATCHDOG_MS) return
      // 先标状态再 abort：UI 上能立刻看到「重连中」，不用等下一次退避。
      timedOut = true
      setState('retrying', '心跳超时（已主动重连）')
      controller?.abort()
    }, WATCHDOG_TICK_MS)
  }

  const buildUrl = (): string => {
    const qs = new URLSearchParams()
    const token = getToken()
    if (token) qs.set('token', token)
    const q = qs.toString()
    return `/api/events${q ? `?${q}` : ''}`
  }

  const run = async (): Promise<void> => {
    if (closed) return
    timedOut = false
    setState(attempt === 0 ? 'connecting' : 'retrying')
    controller = new AbortController()
    const headers: Record<string, string> = { Accept: 'text/event-stream' }
    const token = getToken()
    if (token) headers.Authorization = `Bearer ${token}`
    if (cursor !== undefined) headers['Last-Event-ID'] = String(cursor)

    try {
      const resp = await fetch(buildUrl(), {
        headers,
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!resp.ok) {
        // 401：token 失效/未就位。清 token 并走 REST 同一套 unauthorized 事件。
        if (resp.status === 401) {
          setState('closed', 'unauthorized')
          setToken(null)
          closed = true
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('shtdb:unauthorized'))
          }
          return
        }
        throw new Error(`HTTP ${resp.status}`)
      }
      if (!resp.body) throw new Error('响应无 body')
      setState('open')
      attempt = 0
      startWatchdog()

      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        // 任何字节都算「连接活着」：心跳帧、事件帧都走这里。
        lastFrameAt = Date.now()
        buf += decoder.decode(value, { stream: true })
        // 帧以空行分隔；`\r\n` 归一成 `\n` 才能正确切分。
        buf = buf.replace(/\r\n/g, '\n')
        let sep = buf.indexOf('\n\n')
        while (sep !== -1) {
          const raw = buf.slice(0, sep)
          buf = buf.slice(sep + 2)
          const frame = parseFrame(raw)
          if (frame) {
            if (frame.id !== undefined) {
              const n = Number(frame.id)
              if (Number.isFinite(n)) cursor = n
            }
            opts.onFrame(frame)
          }
          sep = buf.indexOf('\n\n')
        }
      }
      // 流正常结束（服务端关闭）：按断线处理，走退避重连。
      throw new Error('stream ended')
    } catch (e) {
      if (closed) return
      // 主动 abort 且不是看门狗触发（= 调用方关闭）时不重连。
      if (e instanceof DOMException && e.name === 'AbortError' && !timedOut) return
      setState(
        'retrying',
        timedOut ? '心跳超时，已主动重连' : e instanceof Error ? e.message : String(e),
      )
    } finally {
      stopWatchdog()
    }

    if (closed) return
    attempt += 1
    const delay = reconnectDelayMs(attempt - 1)
    setTimeout(() => {
      void run()
    }, delay)
  }

  void run()

  return () => {
    closed = true
    stopWatchdog()
    controller?.abort()
    setState('closed')
  }
}
