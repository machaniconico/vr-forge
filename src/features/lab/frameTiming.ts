export function labFrameTiming(now: number, last: number | undefined, continuous: boolean, recording: boolean) {
  const keepRendering = continuous || recording
  const ms = keepRendering && last !== undefined ? now - last : undefined
  return {
    keepRendering,
    ms,
    dt: keepRendering ? Math.min(0.15, (ms ?? 1000 / 60) / 1000) : 0,
    last: keepRendering ? now : undefined,
  }
}
