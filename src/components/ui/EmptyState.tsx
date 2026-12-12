export function EmptyState({
  message,
  label,
  action,
}: {
  message: string
  label: string
  action: () => void
}) {
  return (
    <div className="stack items-center pad">
      <span>{message}</span>
      <button onClick={action}>{label}</button>
    </div>
  )
}
