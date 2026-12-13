import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { oscStartListener, oscStopListener } from '../../../lib/tauriBridge'
import { useAppStore } from '../../../store/useAppStore'
import { toggleOsc } from '../toggleOsc'

vi.mock('@/lib/tauriBridge', () => ({ oscStartListener: vi.fn(), oscStopListener: vi.fn() }))

const initial = useAppStore.getState()
const setPort = (listenPort: string) => useAppStore.getState().setStudio({ listenPort })

beforeEach(() => {
  vi.clearAllMocks()
  useAppStore.setState(initial, true)
})
afterEach(() => useAppStore.setState(initial, true))

describe('palette OSC toggle', () => {
  it.each(['', '0', '1023', '65536', '9001.5'])('does not start on port "%s"', async (port) => {
    setPort(port)
    await toggleOsc()
    expect(oscStartListener).not.toHaveBeenCalled()
    expect(useAppStore.getState().oscListening).toBe(false)
    expect(useAppStore.getState().toastQueue).toMatchObject([{ level: 'error' }])
    expect(useAppStore.getState().toastQueue[0].message).toContain('1024〜65535')
  })

  it('starts on loopback and receives a batch on a valid port', async () => {
    setPort('9001')
    await toggleOsc()
    expect(oscStartListener).toHaveBeenCalledWith(9001, false, expect.any(Function))
    expect(useAppStore.getState().oscListening).toBe(true)
    const onMessages = vi.mocked(oscStartListener).mock.calls[0][2]
    onMessages?.([
      { address: '/one', args: [], source: '127.0.0.1', timestamp_ms: 1 },
      { address: '/two', args: [], source: '127.0.0.1', timestamp_ms: 2 },
    ])
    expect(useAppStore.getState().oscLogs.map(({ address, direction }) => [address, direction]))
      .toEqual([['/one', 'receive'], ['/two', 'receive']])
  })

  it('can stop even when the port field is invalid', async () => {
    useAppStore.getState().setOscListening(true)
    setPort('')
    await toggleOsc()
    expect(oscStopListener).toHaveBeenCalledOnce()
    expect(useAppStore.getState().oscListening).toBe(false)
  })
})
