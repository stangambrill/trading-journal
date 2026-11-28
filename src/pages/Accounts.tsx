import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { accountStatus, type Account, type Trade } from '../lib/calc'
import { Card, Empty, Money, fmtMoney, todayKey } from '../ui'

function Bar({ used, of, label }: { used: number; of: number; label: string }) {
  const pct = of > 0 ? Math.min(1, used / of) : 0
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span className="text-dim">{label}</span><span className="num text-dim">{fmtMoney(used, false)} / {fmtMoney(of, false)}</span></div>
      <div className="h-1.5 rounded-full bg-card-2" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
        <div className={`h-full rounded-full ${pct >= 0.8 ? 'bg-loss' : 'bg-ink/70'}`} style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  )
}

export function AccountCard({ account, trades, onEdit }: { account: Account; trades: Trade[]; onEdit?: () => void }) {
  const s = accountStatus(account, trades, todayKey())
  const ddUsed = Math.max(0, account.trailingDrawdown - s.distanceToDrawdown)
  return (
    <div className="card card-hover space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{account.name}</h3>
          <p className="text-xs text-dim">{account.firm} · {fmtMoney(account.size, false).replace('.00', '')}</p>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs ${s.breached ? 'border-loss text-loss' : 'border-line text-dim'}`}>
          {s.breached === 'drawdown' ? 'Breached: drawdown' : s.breached === 'daily-loss' ? 'Breached: daily loss' : account.phase === 'eval' ? 'Eval' : 'Funded'}
        </span>
      </div>
      <div className="flex items-end justify-between">
        <div><p className="label">Balance</p><span className="num text-xl font-semibold">{fmtMoney(s.balance, false)}</span></div>
        <div className="text-right"><p className="label">Account PnL</p><Money value={s.balance - account.startBalance} /></div>
      </div>
      <div className="text-sm">
        <span className="text-dim">Distance to drawdown: </span>
        <span className={`num ${s.distanceToDrawdown < account.trailingDrawdown * 0.25 ? 'text-loss' : 'text-ink'}`}>{fmtMoney(s.distanceToDrawdown, false)}</span>
        <span className="text-faint"> (fails at {fmtMoney(s.threshold, false)})</span>
      </div>
      <Bar label="Drawdown used" used={ddUsed} of={account.trailingDrawdown} />
      <Bar label="Daily loss used today" used={s.dailyLossUsed} of={account.dailyLossLimit} />
      {onEdit && <button className="btn w-full" onClick={onEdit}>Edit</button>}
    </div>
  )
}

const EMPTY = { name: '', firm: '', size: '50000', phase: 'eval' as Account['phase'], startBalance: '50000', dailyLossLimit: '1000', trailingDrawdown: '2000' }

export default function Accounts() {
  const accounts = useLiveQuery(() => db.accounts.toArray())
  const trades = useLiveQuery(() => db.trades.where('workspace').equals('prop').toArray())
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState('')
  if (!accounts || !trades) return null

  const set = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const nums = [form.size, form.startBalance, form.dailyLossLimit, form.trailingDrawdown].map(Number)
    if (!form.name.trim() || nums.some((n) => !(n > 0))) return setError('Name and all dollar amounts (above 0) are required.')
    const acc: Account = {
      name: form.name.trim(), firm: form.firm.trim(), phase: form.phase,
      size: nums[0], startBalance: nums[1], dailyLossLimit: nums[2], trailingDrawdown: nums[3],
    }
    if (editing) await db.accounts.put({ ...acc, id: editing })
    else await db.accounts.add(acc)
    setForm(EMPTY); setEditing(null); setError('')
  }
  const edit = (a: Account) => {
    setEditing(a.id!)
    setForm({ name: a.name, firm: a.firm, size: String(a.size), phase: a.phase, startBalance: String(a.startBalance), dailyLossLimit: String(a.dailyLossLimit), trailingDrawdown: String(a.trailingDrawdown) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const remove = async () => {
    if (editing && confirm('Delete this account? Its trades stay in the Prop workspace but are no longer linked to an account.')) {
      await db.accounts.delete(editing); setForm(EMPTY); setEditing(null)
    }
  }
  const field = (k: keyof typeof EMPTY, label: string, type = 'number') => (
    <div>
      <label className="label" htmlFor={`a-${k}`}>{label}</label>
      <input id={`a-${k}`} type={type} className={`input ${type === 'number' ? 'num' : ''}`} value={form[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  )

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Prop accounts</h1>
      <Card title={editing ? 'Edit account' : 'Add account'}>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" noValidate>
          {field('name', 'Name (e.g. Apex 50K #1)', 'text')}
          {field('firm', 'Firm', 'text')}
          <div>
            <label className="label" htmlFor="a-phase">Phase</label>
            <select id="a-phase" className="input" value={form.phase} onChange={(e) => set('phase', e.target.value)}>
              <option value="eval">Evaluation</option><option value="funded">Funded</option>
            </select>
          </div>
          {field('size', 'Account size ($)')}
          {field('startBalance', 'Starting balance ($)')}
          {field('dailyLossLimit', 'Daily loss limit ($)')}
          {field('trailingDrawdown', 'Trailing drawdown ($)')}
          <div className="flex items-end gap-2">
            <button type="submit" className="btn-primary flex-1">{editing ? 'Save' : 'Add account'}</button>
            {editing && <button type="button" className="btn" onClick={() => { setEditing(null); setForm(EMPTY) }}>Cancel</button>}
            {editing && <button type="button" className="btn-danger" onClick={remove}>Delete</button>}
          </div>
          {error && <p role="alert" className="text-sm text-loss sm:col-span-2 lg:col-span-4">{error}</p>}
        </form>
      </Card>
      {accounts.length === 0 ? (
        <Empty>No prop accounts yet. Add your eval or funded accounts above to track drawdown and daily loss.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => <AccountCard key={a.id} account={a} trades={trades.filter((t) => t.accountId === a.id)} onEdit={() => edit(a)} />)}
        </div>
      )}
    </div>
  )
}
