import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getList } from '../lib/db'
import {
  INSTRUMENTS, LOSS_VERDICTS, SESSIONS, WIN_VERDICTS, exitedContracts, nyNow, pnl, risk, rMultiple, sessionFor,
  type Instrument, type Session, type Trade, type Verdict, type Workspace,
} from '../lib/calc'
import { Card, Chips, Money, Segmented, fmtMoney, fmtR, tone, useWorkspace } from '../ui'

type Leg = { price: string; contracts: string; time: string }
type Form = {
  workspace: Workspace; accountId: string; instrument: Instrument; side: 'long' | 'short'
  entryTime: string; session: Session; entry: string; contracts: string; exits: Leg[]; mfe: string; mae: string
  setup: string; stop: string; stopReason: string; target: string; targetReason: string; checklist: string[]
  emotions: string[]; emotionNotes: string; confluences: string[]; confluenceNotes: string
  movedToBE: boolean; trailedStop: boolean; managementNote: string; verdict: Verdict; hindsight: string
}
type Shot = { id?: number; blob: Blob; url: string }

const num = (s: string) => (s.trim() === '' ? NaN : Number(s))
const opt = (s: string) => (s.trim() === '' ? undefined : Number(s))
const str = (n: number | undefined) => (n === undefined ? '' : String(n))

function blank(ws: Workspace): Form {
  const t = nyNow()
  return {
    workspace: ws, accountId: '', instrument: 'NQ', side: 'long', entryTime: t, session: sessionFor(t), entry: '',
    contracts: '1', exits: [{ price: '', contracts: '1', time: '' }], mfe: '', mae: '', setup: '', stop: '',
    stopReason: '', target: '', targetReason: '', checklist: [], emotions: [], emotionNotes: '', confluences: [],
    confluenceNotes: '', movedToBE: false, trailedStop: false, managementNote: '', verdict: '', hindsight: '',
  }
}
const fromTrade = (t: Trade): Form => ({
  ...t, accountId: str(t.accountId), entry: str(t.entry), contracts: str(t.contracts), stop: str(t.stop),
  target: str(t.target), mfe: str(t.mfe), mae: str(t.mae),
  exits: t.exits.map((e) => ({ price: str(e.price), contracts: str(e.contracts), time: e.time })),
})

export default function TradeForm() {
  const { id: idParam } = useParams()
  const editId = idParam ? Number(idParam) : undefined
  const navigate = useNavigate()
  const { ws } = useWorkspace()
  const [f, setF] = useState<Form>(() => blank(ws === 'all' ? 'backtest' : ws))
  const [loaded, setLoaded] = useState(!editId)
  const [shots, setShots] = useState<Shot[]>([])
  const [removed, setRemoved] = useState<number[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const errRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const shotsRef = useRef(shots)
  shotsRef.current = shots

  const accounts = useLiveQuery(() => db.accounts.toArray())
  const lists = useLiveQuery(async () => ({
    emotions: await getList('emotions'), confluences: await getList('confluences'),
    checklist: await getList('checklist'), setups: await getList('setups'),
  }))

  useEffect(() => {
    if (!editId) return
    ;(async () => {
      const t = await db.trades.get(editId)
      if (!t) return navigate('/trades')
      const existing = await db.shots.where('tradeId').equals(editId).toArray()
      setF(fromTrade(t))
      setShots(existing.map((s) => ({ id: s.id, blob: s.blob, url: URL.createObjectURL(s.blob) })))
      setLoaded(true)
    })()
  }, [editId, navigate])
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), [])

  const addFiles = (files: Iterable<File>) => {
    const imgs = [...files].filter((x) => x.type.startsWith('image/'))
    if (imgs.length) setShots((s) => [...s, ...imgs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))])
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/'))
      if (files.length) { e.preventDefault(); addFiles(files) }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])
  const removeShot = (i: number) => {
    const sh = shots[i]
    URL.revokeObjectURL(sh.url)
    if (sh.id) setRemoved((r) => [...r, sh.id!])
    setShots((s) => s.filter((x) => x !== sh))
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))
  const setLeg = (i: number, k: keyof Leg, v: string) => setF((p) => ({ ...p, exits: p.exits.map((e, j) => (j === i ? { ...e, [k]: v } : e)) }))

  // live preview (blank numbers count as 0)
  const z = (s: string) => num(s) || 0
  const preview = {
    instrument: f.instrument, side: f.side, entry: z(f.entry), stop: z(f.stop), contracts: z(f.contracts),
    exits: f.exits.map((e) => ({ price: e.price === '' ? z(f.entry) : z(e.price), contracts: z(e.contracts), time: e.time })),
  }
  const livePnl = pnl(preview)
  const liveRisk = f.stop === '' || f.entry === '' ? 0 : risk(preview)
  const liveR = liveRisk ? rMultiple(preview) : null
  const exited = exitedContracts(preview)
  const verdicts = livePnl > 0 ? WIN_VERDICTS : livePnl < 0 ? LOSS_VERDICTS : [...LOSS_VERDICTS, ...WIN_VERDICTS]

  const validate = (): string[] => {
    const e: string[] = []
    const entry = num(f.entry), contracts = num(f.contracts), stop = num(f.stop)
    if (!(entry > 0)) e.push('Entry price is required.')
    if (!(contracts > 0) || !Number.isInteger(contracts)) e.push('Contracts must be a whole number above 0.')
    if (!(stop > 0)) e.push('Stop loss is required.')
    else if (entry > 0 && (f.side === 'long' ? stop >= entry : stop <= entry)) e.push(`For a ${f.side}, the stop must be ${f.side === 'long' ? 'below' : 'above'} entry.`)
    if (!f.entryTime) e.push('Entry date/time is required.')
    if (f.exits.some((x) => !(num(x.price) > 0) || !(num(x.contracts) > 0))) e.push('Every exit needs a price and contracts.')
    if (contracts > 0 && f.exits.reduce((s, x) => s + (num(x.contracts) || 0), 0) !== contracts) e.push(`Exit contracts must add up to ${contracts}.`)
    if (f.workspace === 'prop' && !f.accountId) e.push('Pick the prop account this trade was on.')
    if (f.verdict && !verdicts.some((v) => v.id === f.verdict)) e.push('The review verdict does not match a winning/losing trade — pick again.')
    return e
  }

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    if (e.length) return requestAnimationFrame(() => errRef.current?.focus())
    setSaving(true)
    const trade: Trade = {
      workspace: f.workspace, accountId: f.workspace === 'prop' ? Number(f.accountId) : undefined,
      instrument: f.instrument, side: f.side, entryTime: f.entryTime, session: f.session, entry: num(f.entry),
      contracts: num(f.contracts), exits: f.exits.map((x) => ({ price: num(x.price), contracts: num(x.contracts), time: x.time })),
      mfe: opt(f.mfe), mae: opt(f.mae), setup: f.setup.trim(), stop: num(f.stop), stopReason: f.stopReason,
      target: opt(f.target), targetReason: f.targetReason, checklist: f.checklist, emotions: f.emotions,
      emotionNotes: f.emotionNotes, confluences: f.confluences, confluenceNotes: f.confluenceNotes,
      movedToBE: f.movedToBE, trailedStop: f.trailedStop, managementNote: f.managementNote, verdict: f.verdict,
      hindsight: f.hindsight, createdAt: Date.now(),
    }
    try {
      const id = await db.transaction('rw', db.trades, db.shots, async () => {
        let id = editId
        if (id) {
          const old = await db.trades.get(id)
          await db.trades.put({ ...trade, id, createdAt: old?.createdAt ?? trade.createdAt })
        } else id = await db.trades.add(trade)
        await db.shots.bulkDelete(removed)
        await db.shots.bulkAdd(shots.filter((s) => !s.id).map((s) => ({ tradeId: id!, blob: s.blob })))
        return id
      })
      navigate(`/trade/${id}`)
    } catch (err) {
      setSaving(false)
      setErrors([`Could not save: ${(err as Error).message}`])
    }
  }

  if (!loaded || !lists || !accounts) return null

  return (
    <form onSubmit={save} className="space-y-6" noValidate>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{editId ? 'Edit trade' : 'Log trade'}</h1>
        <Segmented<Workspace> label="Trade type" value={f.workspace} onChange={(v) => set('workspace', v)}
          options={[{ id: 'backtest', label: 'Backtest' }, { id: 'paper', label: 'Paper' }, { id: 'prop', label: 'Prop' }]} />
      </div>

      {errors.length > 0 && (
        <div ref={errRef} tabIndex={-1} role="alert" className="card border border-loss/40 p-4 text-sm">
          <p className="mb-1 font-semibold text-loss">Fix these before saving:</p>
          <ul className="list-disc pl-5 text-dim">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <Card title="Execution">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {f.workspace === 'prop' && (
                <Field label="Prop account" id="acc" className="sm:col-span-2 lg:col-span-4">
                  {accounts.length ? (
                    <select id="acc" className="input" value={f.accountId} onChange={(e) => set('accountId', e.target.value)}>
                      <option value="">Choose account…</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.firm} ({a.phase})</option>)}
                    </select>
                  ) : (
                    <p className="text-sm text-dim">No prop accounts yet. <Link to="/accounts" className="text-ink underline">Add one first</Link>.</p>
                  )}
                </Field>
              )}
              <Field label="Instrument" id="ins">
                <select id="ins" className="input" value={f.instrument} onChange={(e) => set('instrument', e.target.value as Instrument)}>
                  {INSTRUMENTS.map((i) => <option key={i}>{i}</option>)}
                </select>
              </Field>
              <Field label="Direction" id="side">
                <select id="side" className="input" value={f.side} onChange={(e) => set('side', e.target.value as 'long' | 'short')}>
                  <option value="long">Long</option><option value="short">Short</option>
                </select>
              </Field>
              <Field label="Entry date & time (New York)" id="et">
                <input id="et" type="datetime-local" className="input" value={f.entryTime}
                  onChange={(e) => setF((p) => ({ ...p, entryTime: e.target.value, session: sessionFor(e.target.value) }))} />
              </Field>
              <Field label="Session" id="ses">
                <select id="ses" className="input" value={f.session} onChange={(e) => set('session', e.target.value as Session)}>
                  {SESSIONS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Entry price" id="en"><NumInput id="en" value={f.entry} onChange={(v) => set('entry', v)} /></Field>
              <Field label="Contracts" id="ct">
                <NumInput id="ct" step="1" value={f.contracts}
                  onChange={(v) => setF((p) => ({ ...p, contracts: v, exits: p.exits.length === 1 ? [{ ...p.exits[0], contracts: v }] : p.exits }))} />
              </Field>
              <Field label="MFE (points)" id="mfe"><NumInput id="mfe" value={f.mfe} onChange={(v) => set('mfe', v)} /></Field>
              <Field label="MAE (points)" id="mae"><NumInput id="mae" value={f.mae} onChange={(v) => set('mae', v)} /></Field>
            </div>

            <fieldset className="mt-5">
              <legend className="label">Exits</legend>
              <div className="space-y-2">
                {f.exits.map((e, i) => (
                  <div key={i} className="grid grid-cols-[1fr_90px_auto] gap-2 sm:grid-cols-[1fr_100px_1fr_auto]">
                    <NumInput aria-label={`Exit ${i + 1} price`} placeholder="Exit price" value={e.price} onChange={(v) => setLeg(i, 'price', v)} />
                    <NumInput aria-label={`Exit ${i + 1} contracts`} placeholder="Qty" step="1" value={e.contracts} onChange={(v) => setLeg(i, 'contracts', v)} />
                    <input aria-label={`Exit ${i + 1} time (New York)`} type="datetime-local" className="input hidden sm:block" value={e.time} onChange={(ev) => setLeg(i, 'time', ev.target.value)} />
                    <button type="button" className="btn px-3" aria-label={`Remove exit ${i + 1}`} disabled={f.exits.length === 1}
                      onClick={() => setF((p) => ({ ...p, exits: p.exits.filter((_, j) => j !== i) }))}>✕</button>
                  </div>
                ))}
              </div>
              <button type="button" className="btn mt-2" onClick={() => setF((p) => ({ ...p, exits: [...p.exits, { price: '', contracts: '', time: '' }] }))}>
                + Add exit (partial)
              </button>
            </fieldset>
          </Card>

          <Card title="Plan & reasoning">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Setup / strategy" id="setup" className="sm:col-span-2">
                <input id="setup" list="setups" className="input" value={f.setup} onChange={(e) => set('setup', e.target.value)} placeholder="e.g. NY open sweep" />
                <datalist id="setups">{lists.setups.map((s) => <option key={s} value={s} />)}</datalist>
              </Field>
              <Field label="Stop loss" id="sl"><NumInput id="sl" value={f.stop} onChange={(v) => set('stop', v)} /></Field>
              <Field label="Take profit" id="tp"><NumInput id="tp" value={f.target} onChange={(v) => set('target', v)} /></Field>
              <Field label="Why the stop is there" id="slr"><Area id="slr" value={f.stopReason} onChange={(v) => set('stopReason', v)} placeholder="Below the swing low that swept liquidity…" /></Field>
              <Field label="Why the target is there" id="tpr"><Area id="tpr" value={f.targetReason} onChange={(v) => set('targetReason', v)} placeholder="Opposing liquidity / previous day high…" /></Field>
            </div>
            <div className="mt-5"><Chips label="Pre-trade checklist (tick what was true)" options={lists.checklist} selected={f.checklist} onChange={(v) => set('checklist', v)} /></div>
          </Card>

          <Card title="Psychology">
            <div className="space-y-5">
              <Chips label="Confluences" options={lists.confluences} selected={f.confluences} onChange={(v) => set('confluences', v)} />
              <Area id="cn" aria-label="Confluence notes" value={f.confluenceNotes} onChange={(v) => set('confluenceNotes', v)} placeholder="Confluence notes" />
              <Chips label="Emotions during the trade" options={lists.emotions} selected={f.emotions} onChange={(v) => set('emotions', v)} />
              <Area id="emn" aria-label="Emotion notes" value={f.emotionNotes} onChange={(v) => set('emotionNotes', v)} placeholder="How did you feel before, during and after?" />
            </div>
          </Card>

          <Card title="Management">
            <div className="mb-4 flex flex-wrap gap-6">
              <Check label="Moved stop to break-even" checked={f.movedToBE} onChange={(v) => set('movedToBE', v)} />
              <Check label="Trailed stop" checked={f.trailedStop} onChange={(v) => set('trailedStop', v)} />
            </div>
            <Area id="mn" aria-label="How I managed the trade" value={f.managementNote} onChange={(v) => set('managementNote', v)} placeholder="How did you manage the trade while in it?" />
          </Card>

          <Card title="Hindsight review">
            <fieldset>
              <legend className="label">{livePnl > 0 ? 'Was this win from following the plan?' : livePnl < 0 ? 'Was this a statistical or an emotional loss?' : 'Verdict'}</legend>
              <div className="flex flex-wrap gap-2">
                {verdicts.map((v) => (
                  <button key={v.id} type="button" aria-pressed={f.verdict === v.id} onClick={() => set('verdict', f.verdict === v.id ? '' : v.id)}
                    className={`rounded-lg border px-3 py-2 text-sm transition-colors ${f.verdict === v.id ? 'border-ink bg-ink text-black' : 'border-line text-dim hover:text-ink'}`}>
                    {v.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="mt-4"><Area id="hs" aria-label="Hindsight notes" value={f.hindsight} onChange={(v) => set('hindsight', v)} placeholder="Looking back, what would you repeat or change?" /></div>
          </Card>

          <Card title="Screenshots">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-dim"
            >
              <p>Paste with <kbd className="rounded border border-line px-1.5 font-mono text-xs">Ctrl</kbd>+<kbd className="rounded border border-line px-1.5 font-mono text-xs">V</kbd>, drag an image here, or</p>
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Browse files</button>
              <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" aria-label="Upload screenshots"
                onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = '' }} />
            </div>
            {shots.length > 0 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {shots.map((s, i) => (
                  <div key={s.url} className="relative overflow-hidden rounded-lg border border-line">
                    <img src={s.url} alt={`Screenshot ${i + 1}`} className="w-full" />
                    <button type="button" className="btn absolute right-2 top-2 bg-card/90 px-2.5 py-1" onClick={() => removeShot(i)} aria-label={`Remove screenshot ${i + 1}`}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="card space-y-4 p-5" aria-live="polite">
            <div><p className="label">PnL</p><Money value={livePnl} className="text-2xl font-semibold" /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><p className="label">Risk</p><span className="num">{fmtMoney(liveRisk, false)}</span></div>
              <div><p className="label">R</p><span className={`num ${tone(liveR ?? 0)}`}>{fmtR(liveR)}</span></div>
            </div>
            <div>
              <p className="label">Exited</p>
              <span className={`num ${exited === z(f.contracts) ? 'text-dim' : 'text-loss'}`}>{exited} / {z(f.contracts)} contracts</span>
            </div>
            <button type="submit" className="btn-primary w-full" disabled={saving}>{saving ? 'Saving…' : editId ? 'Save changes' : 'Save trade'}</button>
            <button type="button" className="btn w-full" onClick={() => navigate(-1)}>Cancel</button>
          </div>
        </aside>
      </div>
    </form>
  )
}

function Field({ label, id, children, className = '' }: { label: string; id: string; children: ReactNode; className?: string }) {
  return <div className={className}><label className="label" htmlFor={id}>{label}</label>{children}</div>
}
function NumInput({ value, onChange, step = 'any', ...rest }: { value: string; onChange: (v: string) => void; step?: string; id?: string; placeholder?: string; 'aria-label'?: string }) {
  return <input type="number" inputMode="decimal" step={step} className="input num" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
}
function Area({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void; id?: string; placeholder?: string; 'aria-label'?: string }) {
  return <textarea rows={3} className="input resize-y" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
      <input type="checkbox" className="size-4 accent-white" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}
