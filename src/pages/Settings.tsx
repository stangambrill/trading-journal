import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addTradesFromFiles, clearAll, db, download, exportBackup, getList, importBackup, setList, type ListKey } from '../lib/db'
import { pnl, risk, rMultiple, VERDICT_LABEL } from '../lib/calc'
import { Card } from '../ui'

const LISTS: { key: ListKey; title: string; placeholder: string }[] = [
  { key: 'confluences', title: 'Confluence tags', placeholder: 'e.g. Breaker block' },
  { key: 'emotions', title: 'Emotion tags', placeholder: 'e.g. Overconfident' },
  { key: 'checklist', title: 'Pre-trade checklist rules', placeholder: 'e.g. Waited for the 9:30 open' },
  { key: 'setups', title: 'Setups / strategies', placeholder: 'e.g. Asia range breakout' },
]

function ListEditor({ k, title, placeholder }: { k: ListKey; title: string; placeholder: string }) {
  const items = useLiveQuery(() => getList(k), [k])
  const [v, setV] = useState('')
  if (!items) return null
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const s = v.trim()
    if (s && !items.includes(s)) setList(k, [...items, s])
    setV('')
  }
  return (
    <Card title={title}>
      <ul className="mb-3 flex flex-wrap gap-2">
        {items.map((i) => (
          <li key={i} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-3 pr-1 text-sm">
            {i}
            <button className="rounded-full px-1.5 text-faint hover:text-loss" aria-label={`Remove ${i}`} onClick={() => setList(k, items.filter((x) => x !== i))}>✕</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <input className="input" aria-label={`New ${title.toLowerCase()}`} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn" type="submit">Add</button>
      </form>
    </Card>
  )
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

async function exportCsv() {
  const [trades, accounts] = await Promise.all([db.trades.toArray(), db.accounts.toArray()])
  const acc = new Map(accounts.map((a) => [a.id, a.name]))
  const head = ['id', 'workspace', 'account', 'instrument', 'side', 'entryTime', 'session', 'entry', 'contracts', 'exits', 'stop', 'target', 'risk', 'pnl', 'r', 'mfe', 'mae', 'setup', 'checklist', 'confluences', 'emotions', 'movedToBE', 'trailedStop', 'verdict', 'stopReason', 'targetReason', 'confluenceNotes', 'emotionNotes', 'managementNote', 'hindsight']
  const rows = trades.map((t) => [
    t.id, t.workspace, t.accountId ? acc.get(t.accountId) : '', t.instrument, t.side, t.entryTime, t.session, t.entry, t.contracts,
    t.exits.map((e) => `${e.price}x${e.contracts}`).join('; '), t.stop, t.target, risk(t), pnl(t), rMultiple(t), t.mfe, t.mae, t.setup,
    t.checklist.join('; '), t.confluences.join('; '), t.emotions.join('; '), t.movedToBE, t.trailedStop, VERDICT_LABEL[t.verdict] ?? '',
    t.stopReason, t.targetReason, t.confluenceNotes, t.emotionNotes, t.managementNote, t.hindsight,
  ])
  const csv = [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
  download(new Blob([csv], { type: 'text/csv' }), `trading-journal-trades-${new Date().toISOString().slice(0, 10)}.csv`)
}

export default function Settings() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const last = useLiveQuery(async () => (await db.settings.get('lastBackup'))?.value as number | undefined)
  const counts = useLiveQuery(async () => ({ trades: await db.trades.count(), shots: await db.shots.count() }))

  const addRef = useRef<HTMLInputElement>(null)
  const run = async (fn: () => Promise<void | string>, ok = '') => {
    try { setMsg({ ok: true, text: (await fn()) || ok }) } catch (e) { setMsg({ ok: false, text: (e as Error).message }) }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <Card title="Backup">
        <p className="mb-4 text-sm text-dim">
          Everything is stored in this browser only ({counts?.trades ?? 0} trades, {counts?.shots ?? 0} screenshots). Export a backup regularly and keep it somewhere safe, like OneDrive.
          <br />Last backup: <span className="text-ink">{last ? new Date(last).toLocaleString() : 'never'}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => run(async () => download(await exportBackup(), `trading-journal-${new Date().toISOString().slice(0, 10)}.json`), 'Backup downloaded.')}>
            Export backup (.json)
          </button>
          <button className="btn" onClick={() => addRef.current?.click()}>Add trades from file…</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Import backup…</button>
          <button className="btn" onClick={() => run(exportCsv, 'CSV downloaded.')}>Export trades (.csv)</button>
          <button className="btn-danger" onClick={() => {
            if (confirm('Permanently delete ALL trades, screenshots, accounts and settings from this browser? Export a backup first — this cannot be undone.'))
              run(clearAll, 'All data cleared.')
          }}>Clear all data</button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" aria-label="Import backup file" onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file && confirm('Importing replaces ALL current data with the backup. Continue?')) run(() => importBackup(file), 'Backup restored.')
        }} />
        <input ref={addRef} type="file" multiple accept="application/json,.json,image/*" className="sr-only" aria-label="Trades file and screenshots" onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) run(async () => {
            const r = await addTradesFromFiles(files)
            return `Added ${r.added} trade${r.added === 1 ? '' : 's'}${r.skipped ? `, skipped ${r.skipped} already in the journal` : ''}.`
          })
        }} />
        <p className="mt-3 text-xs text-faint">Add trades from file: select the .json trades file together with the screenshots it names (Ctrl+click to pick several). Existing trades are kept.</p>
        {msg && <p role="status" className={`mt-3 whitespace-pre-line text-sm ${msg.ok ? 'text-dim' : 'text-loss'}`}>{msg.text}</p>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {LISTS.map((l) => <ListEditor key={l.key} k={l.key} title={l.title} placeholder={l.placeholder} />)}
      </div>
    </div>
  )
}
