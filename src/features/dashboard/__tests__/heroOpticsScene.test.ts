import * as T from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountHeroScene } from '../HeroOpticsScene'

const renderer = vi.hoisted(() => ({
  render: vi.fn(),
  dispose: vi.fn(),
  forceContextLoss: vi.fn(),
}))
vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: class {
    render = renderer.render
    dispose = renderer.dispose
    forceContextLoss = renderer.forceContextLoss
    getContext = () => ({ isContextLost: () => false })
    setPixelRatio() {}
    setSize() {}
  },
}))

const canvas = { setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove: vi.fn(), getContext: () => ({ fillText() {}, fillRect() {} }) }
const observer = { observe: vi.fn(), disconnect: vi.fn() }
const host = () => ({ clientWidth: 640, clientHeight: 360, dataset: {} as DOMStringMap, append: vi.fn() })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('document', { documentElement: {}, createElement: () => canvas })
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#ffffff' }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('ResizeObserver', class {
    observe = observer.observe
    disconnect = observer.disconnect
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const optics = { fovHorizontal: 100, fovVertical: 90 }
function expectReleased(geometries: ReturnType<typeof vi.spyOn>) {
  expect(canvas.remove).toHaveBeenCalledOnce()
  expect(renderer.forceContextLoss).toHaveBeenCalledOnce()
  expect(renderer.dispose).toHaveBeenCalledOnce()
  expect(geometries).toHaveBeenCalled()
}

describe('hero scene initialization failure', () => {
  it('releases everything when the first render throws', () => {
    const geometries = vi.spyOn(T.BufferGeometry.prototype, 'dispose')
    renderer.render.mockImplementation(() => {
      throw new Error('first render')
    })
    const stage = host()
    expect(() => mountHeroScene(stage as unknown as HTMLElement, optics, () => {})).toThrow('first render')
    expectReleased(geometries)
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(stage.dataset.running).toBeUndefined()
  })

  it('releases everything when observing the host throws', () => {
    const geometries = vi.spyOn(T.BufferGeometry.prototype, 'dispose')
    observer.observe.mockImplementation(() => {
      throw new Error('observe')
    })
    expect(() => mountHeroScene(host() as unknown as HTMLElement, optics, () => {})).toThrow('observe')
    expectReleased(geometries)
  })

  it('keeps resources on success until dispose is called', () => {
    const handle = mountHeroScene(host() as unknown as HTMLElement, optics, () => {})
    expect(renderer.dispose).not.toHaveBeenCalled()
    handle.dispose()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(observer.disconnect).toHaveBeenCalledOnce()
  })
})

describe('hero scene render failure after mount', () => {
  it('stops rAF, releases everything and notifies onLost when a later render throws', () => {
    const geometries = vi.spyOn(T.BufferGeometry.prototype, 'dispose')
    const frames: FrameRequestCallback[] = []
    const request = vi.fn((cb: FrameRequestCallback) => (frames.push(cb), request.mock.calls.length))
    vi.stubGlobal('requestAnimationFrame', request)
    vi.stubGlobal('performance', { now: () => 0 })
    const onLost = vi.fn()
    const stage = host()
    const handle = mountHeroScene(stage as unknown as HTMLElement, optics, onLost)
    expect(renderer.render).toHaveBeenCalledOnce()
    handle.setRunning(true)
    frames.shift()!(100)
    expect(renderer.render).toHaveBeenCalledTimes(2)

    renderer.render.mockImplementation(() => {
      throw new Error('later render')
    })
    expect(() => frames.shift()!(200)).not.toThrow()
    const scheduled = request.mock.calls.length
    expect(onLost).toHaveBeenCalledOnce()
    expectReleased(geometries)
    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(stage.dataset.running).toBeUndefined()
    // tick が予約した次フレームは dispose で取り消される
    expect(cancelAnimationFrame).toHaveBeenLastCalledWith(scheduled)

    // 取り消し漏れのコールバックが来ても再予約・再描画しない。二重 dispose でも解放は 1 回
    const pending = frames.splice(0)
    pending.forEach((cb) => cb(300))
    expect(request).toHaveBeenCalledTimes(scheduled)
    expect(renderer.render).toHaveBeenCalledTimes(3)
    handle.setRunning(true)
    handle.dispose()
    expect(request).toHaveBeenCalledTimes(scheduled)
    expect(renderer.dispose).toHaveBeenCalledOnce()
  })

  it('2回目 render 例外 → dispose 後に旧 canvas で webglcontextlost 発火しても onLost が2回呼ばれない', () => {
    // 実 DOM 同様に add/remove を効かせた canvas。dispose で外し忘れたリスナーが残れば発火する
    const listeners = new Map<string, EventListener>()
    const target = {
      ...canvas,
      addEventListener: (type: string, fn: EventListener) => void listeners.set(type, fn),
      removeEventListener: (type: string, fn: EventListener) => {
        if (listeners.get(type) === fn) listeners.delete(type)
      },
    }
    vi.stubGlobal('document', { documentElement: {}, createElement: () => target })
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.push(cb), frames.length))
    vi.stubGlobal('performance', { now: () => 0 })
    const onLost = vi.fn()
    const handle = mountHeroScene(host() as unknown as HTMLElement, optics, onLost)
    handle.setRunning(true)
    renderer.render.mockImplementation(() => {
      throw new Error('2nd render')
    })
    frames.shift()!(100)
    expect(onLost).toHaveBeenCalledOnce()

    // 旧 canvas に遅れて届いた contextlost は、外し漏れていても disposed ガードで無視される
    const lost = new Event('webglcontextlost', { cancelable: true })
    listeners.get('webglcontextlost')?.(lost)
    expect(onLost).toHaveBeenCalledOnce()
    expect(listeners.has('webglcontextlost')).toBe(false)
  })
})
