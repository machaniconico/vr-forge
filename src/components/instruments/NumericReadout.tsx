/** 数値と単位を分けて組む計器の読み値 */
export function NumericReadout({
  label,
  value,
  unit,
  note,
  align = 'left',
}: {
  label: string
  value: string | number
  unit?: string
  /** 推定値などの但し書き */
  note?: string
  align?: 'left' | 'right'
}) {
  return (
    <div className={'flex flex-col ' + (align === 'right' ? 'items-end text-right' : 'items-start')}>
      <span className="text-[12px] text-muted-foreground tracking-[0.02em]">
        {label}
        {note && <span className="ml-1.5 text-warning">{note}</span>}
      </span>
      <span className="whitespace-nowrap">
        <span className="num text-[22px] font-medium">{value}</span>
        {unit && <span className="num ml-1 text-[12px] text-muted-foreground">{unit}</span>}
      </span>
    </div>
  )
}
