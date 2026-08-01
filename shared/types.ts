/**
 * shared/types.ts — 前后端共享的类型契约
 *
 * Spike 阶段只声明类型，不含业务逻辑。详细字段含义见 CONTEXT.md。
 */

export type VisualState = 'idle' | 'dragging' | 'falling' | 'sleeping' | 'petted'

export interface MoodSnapshot {
  value: number
  lastUpdated: number
}

export interface PetPosition {
  x: number
  y: number
}

export interface PetVelocity {
  vx: number
  vy: number
}

export interface PetState {
  visualState: VisualState
  position: PetPosition
  velocity: PetVelocity
  moodSnapshot: MoodSnapshot
  lastInteractionAt: number
}

/**
 * TabMessage — 多标签通信协议的 discriminated union。
 * 详见 docs/plans/2026-08-01-desktop-pet-design.md §6。
 */
export type TabMessage =
  | { kind: 'hello'; tabId: TabId }
  | { kind: 'state-request'; tabId: TabId }
  | { kind: 'state-response'; targetTabId: TabId; state: PetState }
  | { kind: 'state-update'; originTabId: TabId; state: PetState }

export type TabId = string

/**
 * 后端 API 响应：GET /api/pet/state
 */
export interface PetStateResponse {
  posX: number
  posY: number
  mood: MoodSnapshot
  serverTime: number
}

/**
 * 后端 API 请求：PUT /api/pet/state
 */
export interface PetStateRequest {
  posX: number
  posY: number
  moodValue: number
}

/**
 * 后端 API 响应：PUT /api/pet/state
 */
export interface PetStatePutResponse {
  mood: MoodSnapshot
  serverTime: number
}

export interface AuthRegisterRequest {
  username: string
  password: string
}

export interface AuthLoginRequest {
  username: string
  password: string
}

export interface AuthTokenResponse {
  token: string
  user: { id: number; username: string }
}

export interface MeResponse {
  user: { id: number; username: string }
}

export interface ErrorResponse {
  error: string
}
