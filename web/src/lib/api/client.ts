// REST 客户端核心（`/api/*`）。
//
// 三条铁律：
// 1. **错误体统一解析**：后端所有非 2xx 都是 `{error:{code,message,detail}}`，
//    这里统一转成 `ApiError` 抛出，调用方只处理一种形状。
// 2. **token 只存内存 + localStorage**，且 SSE 走 query（`EventSource` 无法设头）。
// 3. **写操作一律等后端确认**：不做本地乐观更新，版本号由后端返回。

import type {
  AuthStatus,
  EventHistory,
  InfoResponse,
  SystemView,
  ApiErrorBody,
} from './types'

const TOKEN_KEY = 'shtdb.token'

/** SSR（Next 静态导出的构建期预渲染）没有 localStorage，读不到就是 null。 */
function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

let token: string | null = readStoredToken()

export function getToken(): string | null {
  return token
}

export function setToken(next: string | null): void {
  token = next
  if (typeof window === 'undefined') return
  try {
    if (next) window.localStorage.setItem(TOKEN_KEY, next)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // 隐私模式/存储被禁：写盘失败不能影响内存里的登录态
  }
}

/** 后端错误（保留 `code` 供调用方判断）。 */
class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly detail: unknown

  constructor(status: number, code: string, message: string, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
  }

  /** 是否「需要重新登录」。 */
  get isAuthError(): boolean {
    return this.status === 401
  }
}

function authHeaders(): Record<string, string> {
  const t = token
  return t ? { Authorization: `Bearer ${t}` } : {}
}

/** 单次请求超时：后端重启、代理挂死或连接被丢弃时，避免永远 pending。 */
const REQUEST_TIMEOUT_MS = 60_000

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts?: { keepalive?: boolean; timeoutMs?: number },
): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() }
  let payload: BodyInit | undefined
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const timeout = opts?.timeoutMs ?? REQUEST_TIMEOUT_MS
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeout)
  let resp: Response
  let text: string
  try {
    resp = await fetch(path, {
      method,
      headers,
      body: payload,
      signal: ctrl.signal,
      keepalive: opts?.keepalive,
    })
    // 读 body 也在超时保护内：只等头返回就清计时器的话，body 挂住会永远 pending。
    text = await resp.text()
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      if (!timedOut) throw e
      throw new ApiError(
        0,
        'net.timeout',
        `请求超时（${Math.round(timeout / 1000)}s）：${method} ${path}`,
      )
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
  // 401 且本地有 token：说明 token 过期/失效，清掉并通知 AuthProvider 回登录页。
  // 例外：`/api/auth/status` 这类公开接口不触发，避免死循环。
  if (resp.status === 401 && token && !path.startsWith('/api/auth/')) {
    setToken(null)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('shtdb:unauthorized'))
    }
  }
  if (!resp.ok) {
    let code = `http.${resp.status}`
    let message = text || resp.statusText
    let detail: unknown
    try {
      const parsed = JSON.parse(text) as ApiErrorBody
      if (parsed.error) {
        code = parsed.error.code
        message = parsed.error.message
        detail = parsed.error.detail
      }
    } catch {
      // 非 JSON 错误体（网关返回的 HTML 之类）就用原文
    }
    throw new ApiError(resp.status, code, message, detail)
  }
  if (!text) return undefined as T
  const ct = resp.headers.get('content-type') ?? ''
  if (!ct.includes('application/json')) return text as unknown as T
  return JSON.parse(text) as T
}

/** 把查询参数对象编码成 `?a=1&b=2`，跳过空值。 */
export function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    qs.set(k, String(v))
  }
  const q = qs.toString()
  return q ? `?${q}` : ''
}

export const api = {
  info: () => request<InfoResponse>('GET', '/api/info'),

  system: () => request<SystemView>('GET', '/api/system'),

  // ------------------------------------------------------------------ auth

  authStatus: () =>
    // keepalive：页面刷新 / dev HMR 全量刷新会打断在途请求，这个探测不能丢
    request<AuthStatus>('GET', '/api/auth/status', undefined, { keepalive: true }),

  authSetup: (username: string, password: string) =>
    request<{ ok: boolean; username: string }>('POST', '/api/auth/setup', {
      username,
      password,
    }),

  authLogin: async (username: string, password: string) => {
    const out = await request<{ token: string; expires_ms: number }>(
      'POST',
      '/api/auth/login',
      { username, password },
    )
    setToken(out.token)
    return out
  },

  /** 已登录态下修改用户名+密码；成功后旧会话全部失效，需用新凭据重新登录。 */
  authUpdateCredentials: (username: string, password: string) =>
    request<{ ok: boolean; username: string }>('POST', '/api/auth/credentials', {
      username,
      password,
    }),

  authLogout: async () => {
    const out = await request<{ ok: boolean }>('POST', '/api/auth/logout')
    setToken(null)
    return out
  },

  // ------------------------------------------------------------------ 日志

  eventHistory: (after?: number, limit = 200) =>
    request<EventHistory>(
      'GET',
      `/api/events/history${buildQuery({ after, limit })}`,
    ),

  clearEvents: () => request<{ ok: boolean; cleared: number }>('POST', '/api/events/clear', {}),
}
