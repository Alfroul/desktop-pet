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
export const BACKEND_WRITE_DEBOUNCE_MS = 500

// 视觉
export const PET_SIZE = 80
export const SLEEP_TIMEOUT_MS = 30_000

// 多标签同步
export const BROADCAST_CHANNEL_NAME = 'desktop-pet-sync'

// 物理循环 dt 上限（防止卡顿后大跳导致能量爆炸）
export const MAX_DT_SECONDS = 1 / 30
