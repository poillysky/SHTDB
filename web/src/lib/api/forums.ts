import { request } from './client'
import type {
  ForumCrawlerConfig,
  ForumLinkTestResult,
  ForumRulesResponse,
  ParseThreadBody,
  ParseThreadResult,
} from './types'

export function fetchForumRules() {
  return request<ForumRulesResponse>('GET', '/api/forum/rules')
}

export function saveForumConfig(forumId: string, config: ForumCrawlerConfig) {
  return request<{ message: string; forum_id: string; config: ForumCrawlerConfig }>(
    'PUT',
    `/api/forum/${encodeURIComponent(forumId)}/config`,
    { config },
  )
}

export function setActiveForum(forumId: string) {
  return request<{ message: string; active_forum_id: string; focus_forum_id?: string }>(
    'PUT',
    '/api/forum/active',
    { active_forum_id: forumId },
  )
}

export function testForumLink(forumId: string) {
  return request<ForumLinkTestResult>(
    'POST',
    `/api/forum/${encodeURIComponent(forumId)}/link-test`,
    {},
  )
}

export function setActiveBoard(forumId: string, fid: string) {
  return request<{ message: string; forum_id: string; active_board_fid: string; config: ForumCrawlerConfig }>(
    'PUT',
    `/api/forum/${encodeURIComponent(forumId)}/active-board`,
    { fid },
  )
}

export function setEnabledBoards(forumId: string, fids: string[]) {
  return request<{
    message: string
    forum_id: string
    enabled_board_fids: string[]
    active_board_fid: string
    config: ForumCrawlerConfig
  }>('PUT', `/api/forum/${encodeURIComponent(forumId)}/enabled-boards`, { fids })
}

export function clearBoardCursor(forumId: string, boardKey: string) {
  return request<{
    message: string
    forum_id: string
    board_key: string
    board_list_cursors: Record<string, number>
    config: ForumCrawlerConfig
  }>('POST', `/api/forum/${encodeURIComponent(forumId)}/boards/${encodeURIComponent(boardKey)}/clear-cursor`, {})
}

export function parseForumThread(forumId: string, body: ParseThreadBody) {
  return request<ParseThreadResult>(
    'POST',
    `/api/forum/${encodeURIComponent(forumId)}/parse-thread`,
    body,
  )
}
