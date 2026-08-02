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
  /**
   * 最近一次接受的跨标签广播 timestamp（Date.now() of sender）。
   * 用于 last-writer-wins 仲裁（见 ADR-0006）：reducer 接收 TAB_UPDATE /
   * PERSISTED_STATE_LOADED 时，仅当 incoming.timestamp ≥ 此值才合并
   * visualState / position / velocity / lastInteractionAt。
   * moodSnapshot 仍按自身 lastUpdated 比较（更精确）。
   * 初始为 -∞，确保首次接受的广播不会被自身空状态挡住。
   */
  lastBroadcastTs: number
}

/**
 * PetSnapshotBroadcast — 多标签同步时使用的状态快照。
 *
 * 与 PetState 的区别：多一个 `timestamp` 字段，用作 last-writer-wins 仲裁
 * （见 ADR-0006）。timestamp 由发送方写入（Date.now()），接收方 reducer 比较
 * 自己的 lastBroadcastTs 与 incoming.timestamp，只接受更新的。
 *
 * 字段是 PetState 的超集（除 timestamp 外一一对应），便于从 PetState 直接构造。
 */
export interface PetSnapshotBroadcast {
  visualState: VisualState
  position: PetPosition
  velocity: PetVelocity
  moodSnapshot: MoodSnapshot
  lastInteractionAt: number
  timestamp: number
}

/**
 * TabMessage — 多标签通信协议的 discriminated union。
 * 详见 docs/plans/2026-08-01-desktop-pet-design.md §6。
 *
 * hello / state-request 由新上线的标签发出；state-response 由已在线的标签回应
 * （targetTabId 路由到询问者）；state-update 是任意标签在状态变化时主动广播。
 * originTabId 用于过滤自身回声（防御 storage 回退路径），targetTabId 用于点对点回应。
 */
export type TabMessage =
  | { kind: 'hello'; tabId: TabId }
  | { kind: 'state-request'; tabId: TabId }
  | { kind: 'state-response'; targetTabId: TabId; state: PetSnapshotBroadcast }
  | { kind: 'state-update'; originTabId: TabId; state: PetSnapshotBroadcast }

export type TabId = string

/**
 * 后端 API 响应：GET /api/pet/state
 *
 * visualState / lastInteractionAt 为持久化扩展字段（之前客户端写死 'idle'，
 * 现在从后端恢复，让重载后 sleeping/petted 计时上下文连续）。
 */
export interface PetStateResponse {
  posX: number
  posY: number
  mood: MoodSnapshot
  visualState: VisualState
  lastInteractionAt: number
  serverTime: number
}

/**
 * 后端 API 请求：PUT /api/pet/state
 *
 * 全部字段可选 —— PUT 可以只更新位置（拖拽释放）或只更新心情（互动 bump）。
 * 服务端 COALESCE 处理：未传的字段保留旧值。
 */
export interface PetStateRequest {
  posX?: number
  posY?: number
  moodValue?: number
  visualState?: VisualState
  lastInteractionAt?: number
}

/**
 * 后端 API 响应：PUT /api/pet/state
 */
export interface PetStatePutResponse {
  mood: MoodSnapshot
  visualState: VisualState
  lastInteractionAt: number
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
