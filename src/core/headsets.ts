export type HeadsetId = 'quest-3' | 'quest-3s' | 'valve-index' | 'bigscreen-beyond' | 'pico-4-ultra' | 'vision-pro' | 'ps-vr2-pc' | 'custom'
export type GpuArchitecture = 'Tile-Based' | 'Immediate-Mode'
export interface HeadsetProfile {
  id: HeadsetId
  name: string
  width: number
  height: number
  fovHorizontal: number
  fovVertical: number
  refreshRates: readonly number[]
  gpuArchitecture: GpuArchitecture
  fovEstimated?: boolean
  resolutionEstimated?: boolean
}

// Per-eye calculation presets. FOV depends on fit and runtime projection; PCVR assumes a desktop GPU.
export const HEADSETS = [
  { id: 'quest-3', name: 'Quest 3', width: 2064, height: 2208, fovHorizontal: 104, fovVertical: 96, refreshRates: [72, 80, 90, 120], gpuArchitecture: 'Tile-Based' },
  { id: 'quest-3s', name: 'Quest 3S', width: 1832, height: 1920, fovHorizontal: 96, fovVertical: 90, refreshRates: [72, 80, 90, 120], gpuArchitecture: 'Tile-Based' },
  { id: 'valve-index', name: 'Valve Index', width: 1440, height: 1600, fovHorizontal: 108, fovVertical: 105, refreshRates: [80, 90, 120, 144], gpuArchitecture: 'Immediate-Mode', fovEstimated: true },
  { id: 'bigscreen-beyond', name: 'Bigscreen Beyond', width: 2560, height: 2560, fovHorizontal: 93, fovVertical: 90, refreshRates: [75, 90], gpuArchitecture: 'Immediate-Mode', fovEstimated: true },
  { id: 'pico-4-ultra', name: 'PICO 4 Ultra', width: 2160, height: 2160, fovHorizontal: 105, fovVertical: 105, refreshRates: [90], gpuArchitecture: 'Tile-Based', fovEstimated: true },
  { id: 'vision-pro', name: 'Apple Vision Pro', width: 3660, height: 3200, fovHorizontal: 100, fovVertical: 90, refreshRates: [90, 96, 100, 120], gpuArchitecture: 'Tile-Based', fovEstimated: true, resolutionEstimated: true },
  { id: 'ps-vr2-pc', name: 'PS VR2 PC', width: 2000, height: 2040, fovHorizontal: 110, fovVertical: 96, refreshRates: [90, 120], gpuArchitecture: 'Immediate-Mode', fovEstimated: true },
  { id: 'custom', name: 'Custom', width: 0, height: 0, fovHorizontal: 0, fovVertical: 0, refreshRates: [], gpuArchitecture: 'Immediate-Mode' },
] as const satisfies readonly HeadsetProfile[]

export function getHeadset(id: HeadsetId, custom?: HeadsetProfile | null): HeadsetProfile {
  if (id === 'custom' && custom) return { ...custom, id }
  return HEADSETS.find((headset) => headset.id === id) ?? HEADSETS[0]
}
