import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteTrade } from '../lib/db'
import { INSTRUMENTS, VERDICT_LABEL, dayKey, exitedContracts, pnl, risk, rMultiple, type Trade } from '../lib/calc'
import { Card, Empty, Money, fmtDateTime, fmtMoney, fmtR, tone, useTrades } from '../ui'

type SortKey = 'entryTime' | 'instrument' | 'side' | 'setup' | 'contracts' | 'risk' | 'pnl' | 'r'
const COLS: { k: SortKey; label: string; num?: boolean }[] = [
  { k: 'entryTime', label: 'Date' },
  { k: 'instrument', label: 'Instr.' },
  { k: 'side', label: 'Side' },
  { k: 'setup', label: 'Setup' },
  { k: 'contracts', label: 'Qty', num: true },
  { k: 'risk', label: 'Risk', num: true },
  { k: 'pnl', label: 'PnL', num: true },
  { k: 'r', label: 'R', num: true },
]
const value = (t: Trade, k: SortKey): string | number =>
  k === 'pnl' ? pnl(t) : k === 'risk' ? risk(t) : k === 'r' ? rMultiple(t) ?? -Infinity : t[k]

export default function Trades() {
  const trades = useTrades()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const day = params.get('day') ?? ''
  const [q, setQ] = useState('')
  const [instrument, setInstrument] = useState('')
  const [result, setResult] = useState('')
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'entryTime', dir: -1 })

  const rows = useMemo(() => {
    if (!trades) return []
    const ql = q.toLowerCase()
    return trades
      .filter((t) => !day || dayKey(t) === day)
      .filter((t) => !instrument || t.instrument === instrument)
      .filter((t) => !result || (result === 'win' ? pnl(t) > 0 : result === 'loss' ? pnl(t) < 0 : t.verdict === result))
      .filter((t) => !ql || [t.setup, ...t.emotions, ...t.confluences, t.hindsight].join(' ').toLowerCase().includes(ql))
      .sort((a, b) => {
        const x = value(a, sort.k), y = value(b, sort.k)
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
      })
  }, [trades, q, instrument, result, sort, day])

  if (!trades) return null
  const total = rows.reduce((s, t) => s + pnl(t), 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Trades</h1>
        <Link to="/trade/new" className="btn-primary">Log trade</Link>
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="f-q">Search</label>
          <input id="f-q" className="input" placeholder="Setup, tag, note…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="f-i">Instrument</label>
          <select id="f-i" className="input" value={instrument} onChange={(e) => setInstrument(e.target.value)}>
            <option value="">All</option>
            {INSTRUMENTS.map((i) => <option key={i}>{i}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-r">Result</label>
          <select id="f-r" className="input" value={result} onChange={(e) => setResult(e.target.value)}>
            <option value="">All</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            {Object.entries(VERDICT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        {day && <button className="btn" onClick={() => setParams({})}>Day: {day} ✕</button>}
      </div>

      {rows.length === 0 ? (
        <Empty>{trades.length ? 'No trades match these filters.' : 'No trades in this workspace yet.'}</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
            <thead>
              <tr className="border-b border-line text-left text-xs text-faint">
                {COLS.map((c) => (
                  <th key={c.k} scope="col" aria-sort={sort.k === c.k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={`px-4 py-3 font-medium ${c.num ? 'text-right' : ''}`}>
                    <button className="hover:text-ink" onClick={() => setSort({ k: c.k, dir: sort.k === c.k ? (-sort.dir as 1 | -1) : -1 })}>
                      {c.label}{sort.k === c.k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
                <th scope="col" className="px-4 py-3 font-medium">Review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const r = rMultiple(t)
                return (
                  <tr key={t.id} onClick={() => navigate(`/trade/${t.id}`)} className="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-card-2">
                    <td className="px-4 py-3"><Link to={`/trade/${t.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{fmtDateTime(t.entryTime)}</Link></td>
                    <td className="px-4 py-3">{t.instrument}</td>
                    <td className="px-4 py-3 capitalize text-dim">{t.side}</td>
                    <td className="px-4 py-3 text-dim">{t.setup || '—'}</td>
                    <td className="num px-4 py-3 text-right">{t.contracts}</td>
                    <td className="num px-4 py-3 text-right text-dim">{fmtMoney(risk(t), false)}</td>
                    <td className="px-4 py-3 text-right"><Money value={pnl(t)} /></td>
                    <td className={`num px-4 py-3 text-right ${tone(r ?? 0)}`}>{fmtR(r)}</td>
                    <td className="px-4 py-3 text-xs text-dim">{VERDICT_LABEL[t.verdict] ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line text-sm">
                <td className="px-4 py-3 text-dim" colSpan={6}>{rows.length} trade{rows.length === 1 ? '' : 's'}</td>
                <td className="px-4 py-3 text-right"><Money value={total} /></td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------- detail ----------

export function useShotUrls(tradeId: number | undefined) {
  const shots = useLiveQuery(() => (tradeId ? db.shots.where('tradeId').equals(tradeId).toArray() : []), [tradeId])
  const urls = useMemo(() => (shots ?? []).map((s) => ({ id: s.id!, url: URL.createObjectURL(s.blob) })), [shots])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u.url)), [urls])
  return urls
}

export function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label="Screenshot" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={onClose}>
      <img src={url} alt="Trade screenshot, full size" className="max-h-full max-w-full rounded-lg" />
      <button autoFocus className="btn absolute right-4 top-4 bg-card" onClick={onClose}>Close</button>
    </div>
  )
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-line/60 py-2 text-sm last:border-0">
    <dt className="text-dim">{label}</dt>
    <dd className="text-right">{children}</dd>
  </div>
)
const Note = ({ label, text }: { label: string; text: string }) =>
  text ? (
    <div className="mt-3">
      <p className="label">{label}</p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p>
    </div>
  ) : null
const Tags = ({ items }: { items: string[] }) =>
  items.length ? (
    <div className="flex flex-wrap gap-1.5">{items.map((i) => <span key={i} className="rounded-full border border-line px-2.5 py-0.5 text-xs">{i}</span>)}</div>
  ) : <span className="text-faint">—</span>

export function TradeDetail() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const trade = useLiveQuery(async () => (await db.trades.get(id)) ?? null, [id]) // undefined = loading, null = missing
  const account = useLiveQuery(() => (trade?.accountId ? db.accounts.get(trade.accountId) : undefined), [trade?.accountId])
  const shots = useShotUrls(trade?.id)
  const [open, setOpen] = useState<string | null>(null)

  if (trade === undefined) return null
  if (trade === null) return <Empty>Trade not found. <Link to="/trades" className="underline">Back to trades</Link></Empty>
  const p = pnl(trade)
  const r = rMultiple(trade)

  const remove = async () => {
    if (!confirm('Delete this trade and its screenshots? This cannot be undone.')) return
    await deleteTrade(id)
    navigate('/trades')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm capitalize text-dim">{trade.workspace}{account ? ` · ${account.name}` : ''} · {trade.session}</p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {trade.instrument} <span className="capitalize text-dim">{trade.side}</span> · {fmtDateTime(trade.entryTime)}
          </h1>
        </div>
        <div className="flex gap-2">
          <button className="btn-danger" onClick={remove}>Delete</button>
          <Link to={`/trade/${id}/edit`} className="btn-primary">Edit</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card title="PnL"><Money value={p} className="text-2xl font-semibold" /></Card>
        <Card title="R multiple"><span className={`num text-2xl font-semibold ${tone(r ?? 0)}`}>{fmtR(r)}</span></Card>
        <Card title="Risk"><span className="num text-2xl font-semibold">{fmtMoney(risk(trade), false)}</span></Card>
        <Card title="Review"><span className="text-lg font-semibold">{VERDICT_LABEL[trade.verdict] ?? 'Not reviewed'}</span></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Execution">
          <dl>
            <Row label="Entry"><span className="num">{trade.entry} × {trade.contracts}</span></Row>
            {trade.exits.map((e, i) => (
              <Row key={i} label={`Exit ${i + 1}${e.time ? ` · ${fmtDateTime(e.time)}` : ''}`}><span className="num">{e.price} × {e.contracts}</span></Row>
            ))}
            {exitedContracts(trade) !== trade.contracts && <Row label="Open contracts"><span className="num text-loss">{trade.contracts - exitedContracts(trade)}</span></Row>}
            <Row label="MFE / MAE"><span className="num">{trade.mfe ?? '—'} / {trade.mae ?? '—'} pts</span></Row>
          </dl>
        </Card>
        <Card title="Plan">
          <dl>
            <Row label="Setup">{trade.setup || '—'}</Row>
            <Row label="Stop loss"><span className="num">{trade.stop}</span></Row>
            <Row label="Take profit"><span className="num">{trade.target ?? '—'}</span></Row>
            <Row label="Checklist">{trade.checklist.length ? `${trade.checklist.length} ticked` : '—'}</Row>
          </dl>
          <Note label="Why the stop is there" text={trade.stopReason} />
          <Note label="Why the target is there" text={trade.targetReason} />
          {trade.checklist.length > 0 && <div className="mt-3"><Tags items={trade.checklist} /></div>}
        </Card>
        <Card title="Psychology">
          <p className="label">Emotions</p><Tags items={trade.emotions} />
          <Note label="Emotion notes" text={trade.emotionNotes} />
          <p className="label mt-4">Confluences</p><Tags items={trade.confluences} />
          <Note label="Confluence notes" text={trade.confluenceNotes} />
        </Card>
        <Card title="Management & review">
          <dl>
            <Row label="Moved to break-even">{trade.movedToBE ? 'Yes' : 'No'}</Row>
            <Row label="Trailed stop">{trade.trailedStop ? 'Yes' : 'No'}</Row>
          </dl>
          <Note label="How I managed it" text={trade.managementNote} />
          <Note label="Hindsight" text={trade.hindsight} />
        </Card>
      </div>

      {shots.length > 0 && (
        <Card title="Screenshots">
          <div className="grid gap-4 sm:grid-cols-2">
            {shots.map((s, i) => (
              <button key={s.id} onClick={() => setOpen(s.url)} className="overflow-hidden rounded-lg border border-line">
                <img src={s.url} alt={`Screenshot ${i + 1} — open full size`} className="w-full transition-transform hover:scale-[1.02]" />
              </button>
            ))}
          </div>
        </Card>
      )}
      {open && <Lightbox url={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
