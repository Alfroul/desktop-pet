import '@testing-library/jest-dom/vitest'

// jsdom 25 在此环境未提供 PointerEvent 构造器，fireEvent.pointerDown/Up/Move 会退化为 MouseEvent，
// pointerId 字段丢失。@testing-library/dom 通过 `window.PointerEvent` 查找事件类，
// 在此 polyfill 一个最小实现（仅填充 pointerId / pointerType），让 useDragInteraction 能读到 pointerId。
//
// 仅在 jsdom 环境（有 MouseEvent 基类）执行：Node 环境跑 API 测试时 MouseEvent 不存在，
// 强行 extends 会 ReferenceError。
if (
  typeof globalThis.MouseEvent === 'function' &&
  typeof globalThis.PointerEvent === 'undefined'
) {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number
    pointerType: string
    isPrimary: boolean
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 0
      this.pointerType = init.pointerType ?? 'mouse'
      this.isPrimary = init.isPrimary ?? true
    }
  }
  Object.defineProperty(globalThis, 'PointerEvent', {
    value: PointerEventPolyfill,
    writable: true,
    configurable: true,
  })
}
