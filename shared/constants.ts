/**
 * shared/constants.ts — 调参集中地
 *
 * Spike 阶段先定义值；阶段 2 之后会被 shared/mood.ts、shared/physics.ts 真正使用。
 */

// 心情衰减
export const MOOD_DECAY_PER_HOUR = 10
export const MOOD_MIN = 0
export const MOOD_MAX = 100

// 物理
export const GRAVITY = 2000
export const RESTITUTION = 0.5
export const AIR_FRICTION = 0.99
export const SETTLE_THRESHOLD = 50
// 落地瞬间水平速度乘数（模拟地面摩擦冲量）。每次撞地 vx *= 此值。
// 设为 0.5：3 次反弹后 vx 衰减到 12.5%，能立刻感受到阻力。
export const FLOOR_HIT_VX_FACTOR = 0.5

// 同步节流 / 后端写入节流
export const DRAG_BROADCAST_INTERVAL_MS = 50
// 拖拽本地 dispatch 节流：60fps 用户体验足够，再高反而让 reducer 串行处理负担加大。
export const DRAG_MOVE_THROTTLE_MS = 16
// 累计位移 < 此阈值视为单击（互动 bump），≥ 此阈值视为拖拽（释放下落）。
export const CLICK_THRESHOLD_PX = 5

/**
 * 显著事件白名单（约束 1 核心）
 *
 * 仅这些事件触发后端写入（debounced PUT 或 keepalive fetch 兜底）：
 *   - DRAG_END（位置变更：拖拽释放）
 *   - INTERACTION（心情变更：点击/抚摸触发的 bump）
 *   - VISIBILITY_HIDDEN（页面隐藏：visibilitychange→hidden / pagehide）
 *
 * 不在白名单的事件（如 DRAG_MOVE、PHYSICS_TICK、GO_SLEEP）→ 永不写后端。
 * 这些事件只在标签内 / 跨标签生效，避免后端被打爆。
 */
export const BACKEND_WRITE_DEBOUNCE_MS = 500

/**
 * PUT 失败后的最大重试次数（指数退避：500ms / 1s / 2s）。
 * 重试期间不阻塞新互动；超过次数后放弃，但下次显著事件会再次尝试。
 */
export const BACKEND_RETRY_MAX = 3

/**
 * 页面隐藏时 keepalive PUT 的最小间隔（防止短时间内多次 hidden 事件重复写入）。
 */
export const BACKEND_HIDDEN_FLUSH_MIN_INTERVAL_MS = 1000

// 视觉
export const PET_SIZE = 80
export const SLEEP_TIMEOUT_MS = 30_000
// petted 视觉状态持续时间：reducer 的 BACK_TO_IDLE timer 与 CSS .pet-petted 动画
// 必须同源，否则状态/动画不同步。CSS 通过 var(--petted-duration-ms) 读取此值
// （PetVisual 在 inline style 注入，避免硬编码两处）。
export const PETTED_DURATION_MS = 1000

// 多标签同步
export const BROADCAST_CHANNEL_NAME = 'desktop-pet-sync'

// 物理循环 dt 上限（防止卡顿后大跳导致能量爆炸）
export const MAX_DT_SECONDS = 1 / 30
