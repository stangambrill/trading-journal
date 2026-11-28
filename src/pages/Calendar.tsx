import { useState } from 'react'
import { Link } from 'react-router-dom'
import { dailyPnl, dayKey, stats, type Trade } from '../lib/calc'
import { Card, CountUp, fmtMoney, tone, todayKey, useTrades, useWorkspace } from '../ui'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function shiftMonth(ym: string, by: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function CalendarMonth({ trades, large = false }: { trades: Trade[]; large?: boolean }) {
  const latest = trades.reduce((max, t) => (dayKey(t) > max ? dayKey(t) : max), '')
  const [month, setMonth] = useState(() => (latest || todayKey()).slice(0, 7))
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1).getDay()
  const days = new Date(y, m, 0).getDate()
  const monthTrades = trades.filter((t) => dayKey(t).startsWith(month))
  const daily = dailyPnl(monthTrades)
  const counts = new Map<string, number>()
  for (const t of monthTrades) counts.set(dayKey(t), (counts.get(dayKey(t)) ?? 0) + 1)
  const max = Math.max(1, ...[...daily.values()].map(Math.abs))
  const monthNet = monthTrades.length ? stats(monthTrades).net : 0
  const title = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button className="btn px-2.5" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <h3 className="min-w-36 text-center text-sm font-semibold" aria-live="polite">{title}</h3>
          <button className="btn px-2.5" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
        <span className={`num text-sm ${tone(monthNet)}`}>{fmtMoney(monthNet)}</span>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {WEEKDAYS.map((d) => <div key={d} className="pb-1 text-center text-[11px] font-medium text-faint">{d}</div>)}
        {Array.from({ length: first }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, '0')}`
          const p = daily.get(key)
          const n = counts.get(key) ?? 0
          const a = p === undefined ? 0 : 0.14 + 0.5 * (Math.abs(p) / max)
          const bg = p === undefined ? undefined : p > 0 ? `rgb(52 211 153 / ${a})` : p < 0 ? `rgb(248 113 113 / ${a})` : 'rgb(255 255 255 / 0.06)'
          const cls = `flex flex-col justify-between rounded-lg border border-line p-1.5 ${large ? 'min-h-24' : 'min-h-14'}`
          if (p === undefined)
            return <div key={key} className={cls}><span className="text-[11px] text-faint">{i + 1}</span></div>
          return (
            <Link key={key} to={`/trades?day=${key}`} className={`${cls} transition-transform hover:-translate-y-0.5`} style={{ background: bg }} aria-label={`${key}: ${fmtMoney(p)}, ${n} trade${n === 1 ? '' : 's'}`}>
              <span className="text-[11px] text-ink/80">{i + 1}</span>
              <span className={`num font-semibold text-ink ${large ? 'text-sm' : 'text-[10px] sm:text-[11px]'}`}>{fmtMoney(p).replace('.00', '')}</span>
              {large && <span className="text-[11px] text-ink/80">{n} trade{n === 1 ? '' : 's'}</span>}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

export default function CalendarPage() {
  const trades = useTrades()
  const { ws } = useWorkspace()
  if (!trades) return null
  const days = [...dailyPnl(trades).values()]
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="Green days"><CountUp value={days.filter((d) => d > 0).length} format={(n) => Math.round(n).toString()} className="num text-2xl text-profit" /></Card>
        <Card title="Red days"><CountUp value={days.filter((d) => d < 0).length} format={(n) => Math.round(n).toString()} className="num text-2xl text-loss" /></Card>
        <Card title="Best / worst day">
          <span className="num text-lg text-profit">{fmtMoney(Math.max(0, ...days))}</span>
          <span className="text-faint"> / </span>
          <span className="num text-lg text-loss">{fmtMoney(Math.min(0, ...days))}</span>
        </Card>
      </div>
      <Card><CalendarMonth key={ws} trades={trades} large /></Card>
    </div>
  )
}
