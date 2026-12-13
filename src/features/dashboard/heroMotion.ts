export interface HeroMotionState {
  paused: boolean
  documentHidden: boolean
  windowFocused: boolean
  inViewport: boolean
  reducedMotion: boolean
}

/** どれか 1 つでも止める理由があれば requestAnimationFrame を回さない */
export const shouldRunHero = (state: HeroMotionState) =>
  !state.paused && !state.documentHidden && state.windowFocused && state.inViewport && !state.reducedMotion
