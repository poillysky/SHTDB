import { request } from './client'
import type { UsersResponse } from './types'

export function fetchUsers() {
  return request<UsersResponse>('GET', '/api/auth/users')
}

export function createUser(body: {
  username: string
  password: string
  display_name?: string
  roles: string[]
}) {
  return request<{ message: string; user: unknown }>('POST', '/api/auth/users', body)
}

export function updateUser(
  userId: number,
  body: {
    display_name?: string | null
    password?: string
    is_active?: boolean
    roles?: string[]
  },
) {
  return request<{ message: string; user: unknown }>('PUT', `/api/auth/users/${userId}`, body)
}

export function deleteUser(userId: number) {
  return request<{ message: string }>('DELETE', `/api/auth/users/${userId}`)
}
