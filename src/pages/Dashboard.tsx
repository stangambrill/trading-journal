import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../lib/db'
import { equityCurve, pnl, stats, LOSS_VERDICTS, WIN_VERDICTS, type Trade } from '../lib/calc'
import { Card, CountUp, Empty, Segmented, fmtMoney, fmtPF, fmtPct, fmtR, tone, useTrades, useWorkspace } from '../ui'
import { CalendarMonth } from './Calendar'
import { AccountCard } from './Accounts'

export default function Dashboard() {
  const trades = useTrades()
  const { ws } = useWorkspace()
  const accounts = useLiveQuery(() => db.accounts.toArray())
  if (!trades) return null
  const s = stats(trades)
  const wsLabel = ws === 'all' ? 'All workspaces' : ws[0].toUpperCase() + ws.slice(1)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-dim">{wsLabel}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        </div>
        <Link to="/trade/new" className="btn-primary md:hidden">Log trade</Link>
      </div>

      {trades.length === 0 ? (
        <Empty>
          No trades in this workspace yet. <Link to="/trade/new" className="text-ink underline underline-offset-4">Log your first trade</Link>.
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Net PnL" value={s.net} format={(n) => fmtMoney(n)} cls={tone(s.net)} />
            <Tile label="Win rate" value={s.winRate} format={fmtPct} />
            <Tile label="Profit factor" value={s.profitFactor} format={fmtPF} cls={s.profitFactor >= 1 ? 'text-profit' : 'text-loss'} />
            <Tile label="Avg R" value={s.avgR ?? 0} format={(n) => (s.avgR === null ? '—' : fmtR(n))} cls={tone(s.avgR ?? 0)} />
            <Tile label="Expectancy" value={s.expectancy} format={(n) => fmtMoney(n)} cls={tone(s.expectancy)} />
            <Tile label="Trades" value={s.count} format={(n) => Math.round(n).toString()} />
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <Card title="Equity curve" className="xl:col-span-3"><Equity trades={trades} /></Card>
            <Card title="Calendar" className="xl:col-span-2"><CalendarMonth key={ws} trades={trades} /></Card>
          </div>

          <Psychology trades={trades} />
        </>
      )}

      {(ws === 'prop' || ws === 'all') && accounts && accounts.length > 0 && (
        <section aria-label="Prop accounts">
          <h2 className="mb-3 text-sm font-semibold text-dim">Prop accounts</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {accounts.map((a) => <AccountCard key={a.id} account={a} trades={trades.filter((t) => t.accountId === a.id)} />)}
          </div>
        </section>
      )}
    </div>
  )
}

function Tile({ label, value, format, cls = 'text-ink' }: { label: string; value: number; format: (n: number) => string; cls?: string }) {
  return (
    <div className="card card-hover p-4">
      <p className="text-xs font-medium text-dim">{label}</p>
      <CountUp value={value} format={format} className={`num mt-2 block text-xl font-semibold ${cls}`} />
    </div>
  )
}

const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Equity({ trades }: { trades: Trade[] }) {
  const data = [{ time: '', equity: 0, n: 0 }, ...equityCurve(trades).map((p, i) => ({ ...p, n: i + 1 }))]
  const up = data[data.length - 1].equity >= 0
  const color = up ? '#34D399' : '#F87171'
  return (
    <div className="h-64" role="img" aria-label={`Equity curve ending at ${fmtMoney(data[data.length - 1].equity)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#222" vertical={false} />
          <XAxis dataKey="n" tick={{ fill: '#8c8c8c', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: '#8c8c8c', fontSize: 11, fontFamily: 'JetBrains Mono Variable' }} axisLine={false} tickLine={false} width={64} tickFormatter={(v: number) => `$${v.toLocaleString()}`} />
          <Tooltip
            contentStyle={{ background: '#1d1d1d', border: '1px solid #2a2a2a', borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: '#a8a8a8' }}
            labelFormatter={(n) => `Trade #${n}`}
            formatter={(v) => [fmtMoney(Number(v)), 'Equity']}
          />
          <Area type="linear" dataKey="equity" stroke={color} strokeWidth={2} fill="url(#eqFill)" isAnimationActive={!reduce} animationDuration={600} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

type GroupBy = 'emotions' | 'confluences' | 'setup' | 'session'
const GROUPS: { id: GroupBy; label: string }[] = [
  { id: 'emotions', label: 'Emotion' },
  { id: 'confluences', label: 'Confluence' },
  { id: 'setup', label: 'Setup' },
  { id: 'session', label: 'Session' },
]

function group(trades: Trade[], by: GroupBy) {
  const m = new Map<string, Trade[]>()
  for (const t of trades) {
    const keys = by === 'emotions' ? t.emotions : by === 'confluences' ? t.confluences : [t[by] || '(none)']
    for (const k of keys) m.set(k, [...(m.get(k) ?? []), t])
  }
  return [...m.entries()].map(([k, ts]) => ({ k, ...stats(ts) })).sort((a, b) => b.net - a.net)
}

function Psychology({ trades }: { trades: Trade[] }) {
  const [by, setBy] = useState<GroupBy>('emotions')
  const losses = trades.filter((t) => pnl(t) < 0)
  const wins = trades.filter((t) => pnl(t) > 0)
  const rows = group(trades, by)
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)))

  const Verdicts = ({ title, list, items }: { title: string; list: readonly { id: string; label: string }[]; items: Trade[] }) => {
    const unreviewed = items.filter((t) => !list.some((v) => v.id === t.verdict)).length
    return (
      <div>
        <h3 className="mb-3 text-xs font-medium text-dim">{title} ({items.length})</h3>
        <ul className="space-y-2">
          {list.map((v) => {
            const its = items.filter((t) => t.verdict === v.id)
            const pct = items.length ? its.length / items.length : 0
            return (
              <li key={v.id}>
                <div className="flex justify-between text-sm"><span>{v.label}</span><span className="num text-dim">{its.length} · {fmtMoney(its.reduce((s, t) => s + pnl(t), 0))}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-card-2"><div className="h-full rounded-full bg-ink/70" style={{ width: `${pct * 100}%` }} /></div>
              </li>
            )
          })}
          {unreviewed > 0 && <li className="text-xs text-faint">{unreviewed} not reviewed yet</li>}
        </ul>
      </div>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card title="Hindsight review" className="lg:col-span-2">
        <div className="space-y-6">
          <Verdicts title="Losses" list={LOSS_VERDICTS} items={losses} />
          <Verdicts title="Wins" list={WIN_VERDICTS} items={wins} />
        </div>
      </Card>
      <Card title="PnL by" className="lg:col-span-3" action={<Segmented label="Group PnL by" value={by} options={GROUPS} onChange={setBy} />}>
        {rows.length === 0 ? (
          <p className="text-sm text-faint">No tags on these trades yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-faint">
              <tr><th className="pb-2 font-medium">{GROUPS.find((g) => g.id === by)!.label}</th><th className="pb-2 font-medium">Trades</th><th className="pb-2 font-medium">Win %</th><th className="w-2/5 pb-2 text-right font-medium">Net PnL</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.k} className="border-t border-line">
                  <td className="py-2 pr-2">{r.k}</td>
                  <td className="num py-2 text-dim">{r.count}</td>
                  <td className="num py-2 text-dim">{fmtPct(r.winRate)}</td>
                  <td className="py-2">
                    <div className="flex items-center justify-end gap-3">
                      <div className="hidden h-1.5 flex-1 rounded-full bg-card-2 sm:block">
                        <div className={`h-full rounded-full ${r.net >= 0 ? 'bg-profit' : 'bg-loss'}`} style={{ width: `${(Math.abs(r.net) / max) * 100}%` }} />
                      </div>
                      <span className={`num w-24 text-right ${tone(r.net)}`}>{fmtMoney(r.net)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}
