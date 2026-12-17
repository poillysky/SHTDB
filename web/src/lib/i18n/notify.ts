// 事件流水 i18n 文案表。
//
// 后端透传的 message_key 有两种形态：裸键 `task.failed` 与带命名空间
// `notify.task.failed`。这里统一收敛：查表前先剥掉 `notify.` 前缀。
// 未收录的 key 原样返回，便于排查新增事件。

/** 已知事件键 → 中文显示文案。 */
const NOTIFY_MESSAGES: Record<string, string> = {
  'system.started': '服务已启动',
  'auth.password_set': '登录密码已设置',
  'crawl.started': '采集任务已开始',
  'crawl.finished': '采集任务已完成',
  'crawl.failed': '采集任务失败',
  'import.finished': '导入完成',
  'resource.imported': '资源已入库',
  'task.cancelled': '任务已取消',
}

/**
 * 把 message_key 翻译成中文文案。
 *
 * 剥前缀只认 `notify.` 一次，避免畸形键被静默收敛。
 */
export function notifyMessageKey(key: string | null | undefined): string {
  if (!key) return ''
  const bare = key.startsWith('notify.') ? key.slice('notify.'.length) : key
  return NOTIFY_MESSAGES[bare] ?? key
}
