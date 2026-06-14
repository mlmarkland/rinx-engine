type Props = {
  onReset: () => void
  label?: string
}

export function StepToolbar({ onReset, label = 'Reset selections' }: Props) {
  return (
    <div className="step-toolbar">
      <button type="button" className="btn subtle" onClick={onReset}>
        {label}
      </button>
    </div>
  )
}