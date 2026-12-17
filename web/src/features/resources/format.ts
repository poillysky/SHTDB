import type { LinkKind, ResourceItem } from '@/lib/api/types'

export const RESULT_LABELS: Record<string, string> = {
  all: '全部',
  magnet: '磁力',
  ed2k: 'ED2K',
  '115share': '115分享',
  stub: '占位',
  failed: '失败',
  multi: '多资源',
}

export function formatSize(n: number): string {
  if (!n || n <= 0) return '—'
  const gb = n / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(2)} GB`
  const mb = n / 1024 ** 2
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 展示「主板块 · 子分类」；兼容旧库用 `-` 分隔的写法。 */
export function formatBoardName(boardName?: string | null, boardFid?: string | null): string {
  const raw = (boardName || '').trim()
  if (raw) {
    if (raw.includes(' · ')) return raw
    const i = raw.indexOf('-')
    if (i > 0 && i < raw.length - 1) return `${raw.slice(0, i)} · ${raw.slice(i + 1)}`
    if (!/^fid[-\s]?\d+/i.test(raw)) return raw
  }
  const fid = (boardFid || '').trim()
  if (!fid) return '—'
  return fid.includes(':') ? fid : `fid ${fid}`
}

/** 从板块展示名拆出主板块 / 子分类。 */
function splitBoardName(name: string): { parent: string; child: string | null } {
  const raw = (name || '').trim()
  if (!raw) return { parent: '', child: null }
  const mid = raw.indexOf(' · ')
  if (mid > 0) {
    return { parent: raw.slice(0, mid).trim(), child: raw.slice(mid + 3).trim() || null }
  }
  const dash = raw.indexOf('-')
  if (dash > 0 && dash < raw.length - 1) {
    return { parent: raw.slice(0, dash).trim(), child: raw.slice(dash + 1).trim() || null }
  }
  return { parent: raw, child: null }
}

interface BoardFacetNode {
  parent: string
  total: number
  self: { name: string; count: number } | null
  children: Array<{ name: string; label: string; count: number }>
}

/** 把板块计数按主板块分组，子分类挂在下面。 */
export function buildBoardFacetTree(items: Array<{ name: string; count: number }>): BoardFacetNode[] {
  const map = new Map<string, BoardFacetNode>()
  for (const item of items) {
    const name = (item.name || '').trim()
    if (!name) continue
    const count = Number(item.count) || 0
    const { parent, child } = splitBoardName(name)
    if (!parent) continue
    let node = map.get(parent)
    if (!node) {
      node = { parent, total: 0, self: null, children: [] }
      map.set(parent, node)
    }
    if (child) {
      node.children.push({ name, label: child, count })
      node.total += count
    } else {
      node.self = { name, count }
      node.total += count
    }
  }
  const nodes = [...map.values()]
  for (const node of nodes) {
    node.children.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh'))
  }
  return nodes.sort((a, b) => b.total - a.total || a.parent.localeCompare(b.parent, 'zh'))
}

const KIND_OUTCOME: Record<string, string> = {
  magnet: '已提取主链',
  ed2k: '已提取主链',
  '115share': '已提取115分享',
  stub: '无下载链 · 占位入库',
  failed: '解析失败',
}

export function formatOutcome(kind: LinkKind, importOutcome?: string | null): string {
  const detail = (importOutcome || '').trim()
  if (detail) {
    if (kind === 'stub') return detail.includes('占位') ? detail : `${detail} · 占位入库`
    return detail
  }
  return KIND_OUTCOME[kind] || kind
}

export function resourceLinks(item: Pick<ResourceItem, 'ed2k_link' | 'ed2k_links'>): string[] {
  if (item.ed2k_links?.length) return item.ed2k_links
  return item.ed2k_link ? [item.ed2k_link] : []
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 回退到 execCommand
  }
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}
