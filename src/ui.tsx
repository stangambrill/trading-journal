import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './lib/db'
import type { WorkspaceView } from './lib/calc'

// ---------- workspace ----------
const WsCtx = createContext<{ ws: WorkspaceView; setWs: (w: WorkspaceView) => void }>({ ws: 'backtest', setWs: () => {} })

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [ws, setWsState] = useState<WorkspaceView>(() => (localStorage.getItem('tj.workspace') as WorkspaceView) || 'backtest')
  const setWs = (w: WorkspaceView) => {
    localStorage.setItem('tj.workspace', w)
    setWsState(w)
  }
  return <WsCtx.Provider value={{ ws, setWs }}>{children}</WsCtx.Provider>
}
export const useWorkspace = () => useContext(WsCtx)

/** Trades in the selected workspace; undefined while loading. */
export function useTrades() {
  const { ws } = useWorkspace()
  const res = useLiveQuery(
    async () => ({ ws, rows: await (ws === 'all' ? db.trades.toArray() : db.trades.where('workspace').equals(ws).toArray()) }),
    [ws],
  )
  // useLiveQuery keeps returning the previous workspace's rows until the new query resolves
  return res?.ws === ws ? res.rows : undefined
}

// ---------- formatting ----------
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const fmtMoney = (n: number, signed = true) => (signed && n > 0 ? '+' : '') + usd.format(n)
export const fmtR = (r: number | null) => (r === null ? '—' : `${r > 0 ? '+' : ''}${r.toFixed(2)}R`)
export const fmtPct = (n: number) => `${(n * 100).toFixed(1)}%`
export const fmtPF = (n: number) => (n === Infinity ? '∞' : n.toFixed(2))
export const tone = (n: number) => (n > 0 ? 'text-profit' : n < 0 ? 'text-loss' : 'text-dim')
export const fmtDateTime = (s: string) =>
  s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'
export { todayKey } from './lib/calc'

// ---------- components ----------
export function Card({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-5 ${className}`} aria-label={title}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-sm font-semibold text-dim">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Money({ value, className = '' }: { value: number; className?: string }) {
  return <span className={`num ${tone(value)} ${className}`}>{fmtMoney(value)}</span>
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Animates a number from its previous value to `value`. */
export function CountUp({ value, format, className = '' }: { value: number; format: (n: number) => string; className?: string }) {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    if (!Number.isFinite(value) || !Number.isFinite(shown) || reduceMotion()) return setShown(value)
    const from = shown
    const start = performance.now()
    let raf = 0
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 600)
      setShown(from + (value - from) * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return <span className={className}>{format(Number.isFinite(value) ? shown : value)}</span>
}

export function Chips({ label, options, selected, onChange }: { label: string; options: string[]; selected: string[]; onChange: (s: string[]) => void }) {
  const toggle = (o: string) => onChange(selected.includes(o) ? selected.filter((s) => s !== o) : [...selected, o])
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = selected.includes(o)
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(o)}
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${on ? 'border-ink bg-ink text-black' : 'border-line text-dim hover:border-[#3a3a3a] hover:text-ink'}`}
            >
              {o}
            </button>
          )
        })}
        {options.length === 0 && <span className="text-sm text-faint">No tags yet — add some in Settings.</span>}
      </div>
    </fieldset>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-card-2 p-1 shadow-card">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${value === o.id ? 'bg-ink text-black' : 'text-dim hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-dim">{children}</div>
}
