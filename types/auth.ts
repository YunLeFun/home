export interface YunleSessionUser {
  id: string
  name?: string
  avatarUrl?: string
}

export type YunleSessionProvider = 'oidc'

export type YunleSessionReason = 'missing_session'

export interface YunleSession {
  authenticated: boolean
  provider: YunleSessionProvider
  user: YunleSessionUser | null
  reason?: YunleSessionReason
  logoutUrl: string
  authOrigin: string
}
