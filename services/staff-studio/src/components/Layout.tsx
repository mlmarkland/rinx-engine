import type { ReactNode } from 'react'

type Props = {
  children: ReactNode
  step?: number
  onHome?: () => void
}

const STEPS = ['Geography', 'Voter criteria & engagement', 'Review & pull']

export function Layout({ children, step, onHome }: Props) {
  return (
    <div className="app">
      <header className="header">
        <button type="button" className="brand" onClick={onHome}>
          <span className="brand-mark">RINX</span>
          <span className="brand-sub">Segment Studio</span>
        </button>
        <nav className="header-links">
          <a href="https://staff.rinx.win" target="_blank" rel="noreferrer">
            Workflow queue
          </a>
          <a href="https://www.rinx.win" target="_blank" rel="noreferrer">
            Donor site
          </a>
        </nav>
      </header>

      {step !== undefined && (
        <ol className="steps" aria-label="Wizard progress">
          {STEPS.map((label, i) => (
            <li key={label} className={i + 1 === step ? 'active' : i + 1 < step ? 'done' : ''}>
              <span className="step-num">{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      )}

      <main className="main">{children}</main>

      <footer className="footer">
        RINX PAC · FEC C00950824 · Staff use only — no public voter data
      </footer>
    </div>
  )
}