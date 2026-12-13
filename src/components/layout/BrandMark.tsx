/** 左右の視錐台が重なる領域(両眼視野)を熱色で塗った VR Forge の標章 */
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className="shrink-0">
      <path d="M12 11.7 15.8 4H8.2Z" fill="var(--color-accent)" />
      <path d="M8 20 2 4h13.8L12 11.7ZM16 20 22 4H8.2L12 11.7Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="8" cy="20.5" r="1.8" fill="currentColor" />
      <circle cx="16" cy="20.5" r="1.8" fill="currentColor" />
    </svg>
  )
}
