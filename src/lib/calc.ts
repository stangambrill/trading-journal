export type Workspace = 'backtest' | 'paper' | 'prop'
export type WorkspaceView = Workspace | 'all'
export type Instrument = 'NQ' | 'ES' | 'MNQ' | 'MES'
export type Session = 'Asia' | 'London' | 'NY AM' | 'NY PM'
export type Verdict = '' | 'statistical' | 'emotional' | 'execution' | 'plan-win' | 'lucky-win'

export const POINT_VALUE: Record<Instrument, number> = { NQ: 20, ES: 50, MNQ: 2, MES: 5 }
export const INSTRUMENTS = Object.keys(POINT_VALUE) as Instrument[]
export const SESSIONS: Session[] = ['Asia', 'London', 'NY AM', 'NY PM']
export const WORKSPACES: { id: WorkspaceView; label: string }[] = [
  { id: 'backtest', label: 'Backtest' },
  { id: 'paper', label: 'Paper' },
  { id: 'prop', label: 'Prop' },
  { id: 'all', label: 'All' },
]
export const LOSS_VERDICTS = [
  { id: 'statistical', label: 'Statistical loss' },
  { id: 'emotional', label: 'Emotional loss' },
  { id: 'execution', label: 'Execution error' },
] as const
export const WIN_VERDICTS = [
  { id: 'plan-win', label: 'Plan win' },
  { id: 'lucky-win', label: 'Lucky win (broke rules)' },
] as const
export const VERDICT_LABEL: Record<string, string> = Object.fromEntries(
  [...LOSS_VERDICTS, ...WIN_VERDICTS].map((v) => [v.id, v.label]),
)

export interface ExitLeg { price: number; contracts: number; time: string }

export interface Trade {
  id?: number
  workspace: Workspace
  accountId?: number
  instrument: Instrument
  side: 'long' | 'short'
  entryTime: string // datetime-local, e.g. 2026-11-28T09:45
  session: Session
  entry: number
  contracts: number
  exits: ExitLeg[]
  mfe?: number // points
  mae?: number // points
  setup: string
  stop: number
  stopReason: string
  target?: number
  targetReason: string
  checklist: string[] // rules ticked before entry
  emotions: string[]
  emotionNotes: string
  confluences: string[]
  confluenceNotes: string
  movedToBE: boolean
  trailedStop: boolean
  managementNote: string
  verdict: Verdict
  hindsight: string
  createdAt: number
}

export interface Account {
  id?: number
  name: string
  firm: string
  size: number
  phase: 'eval' | 'funded'
  startBalance: number
  dailyLossLimit: number
  trailingDrawdown: number
}

type PnlInput = Pick<Trade, 'instrument' | 'side' | 'entry' | 'exits'>

export function pnl(t: PnlInput): number {
  const dir = t.side === 'long' ? 1 : -1
  const pv = POINT_VALUE[t.instrument]
  return round2(t.exits.reduce((sum, e) => sum + (e.price - t.entry) * dir * pv * e.contracts, 0))
}

export function risk(t: Pick<Trade, 'instrument' | 'entry' | 'stop' | 'contracts'>): number {
  return round2(Math.abs(t.entry - t.stop) * POINT_VALUE[t.instrument] * t.contracts)
}

export function rMultiple(t: PnlInput & Pick<Trade, 'stop' | 'contracts'>): number | null {
  const r = risk(t)
  return r > 0 ? round2(pnl(t) / r) : null
}

export function exitedContracts(t: Pick<Trade, 'exits'>): number {
  return t.exits.reduce((s, e) => s + e.contracts, 0)
}

export interface Stats {
  count: number
  net: number
  winRate: number // 0..1
  profitFactor: number // Infinity when no losses
  avgR: number | null
  expectancy: number // $ per trade
}

export function stats(trades: Trade[]): Stats {
  const pnls = trades.map(pnl)
  const wins = pnls.filter((p) => p > 0)
  const grossWin = wins.reduce((a, b) => a + b, 0)
  const grossLoss = Math.abs(pnls.filter((p) => p < 0).reduce((a, b) => a + b, 0))
  const rs = trades.map(rMultiple).filter((r): r is number => r !== null)
  const net = round2(pnls.reduce((a, b) => a + b, 0))
  return {
    count: trades.length,
    net,
    winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : 0) : round2(grossWin / grossLoss),
    avgR: rs.length ? round2(rs.reduce((a, b) => a + b, 0) / rs.length) : null,
    expectancy: trades.length ? round2(net / trades.length) : 0,
  }
}

export const byTime = (a: Trade, b: Trade) => a.entryTime.localeCompare(b.entryTime)

// All typed times are New York wall-clock time (what futures charts use), stored as 'YYYY-MM-DDTHH:MM'.

/** Current New York time as 'YYYY-MM-DDTHH:MM'. */
export function nyNow(now = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** Futures trading day: the session that opens at 18:00 ET belongs to the next calendar day. */
export function dayKey(t: Pick<Trade, 'entryTime'>): string {
  const date = t.entryTime.slice(0, 10)
  if (Number(t.entryTime.slice(11, 13)) < 18) return date
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}
export const todayKey = () => dayKey({ entryTime: nyNow() })

export function equityCurve(trades: Trade[]): { time: string; equity: number }[] {
  let eq = 0
  return [...trades].sort(byTime).map((t) => ({ time: t.entryTime, equity: (eq = round2(eq + pnl(t))) }))
}

export function dailyPnl(trades: Trade[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of trades) m.set(dayKey(t), round2((m.get(dayKey(t)) ?? 0) + pnl(t)))
  return m
}

export interface AccountStatus {
  balance: number
  peak: number
  threshold: number // balance at which the account fails
  distanceToDrawdown: number
  dailyLossUsed: number // today's loss, >= 0
  dailyLossLeft: number
  breached: 'drawdown' | 'daily-loss' | null
}

// shortcut: trailing drawdown trails the peak closed-trade balance and locks at the start balance
// (Topstep-style); firms that lock at start + $100 (Apex) or trail intraday need a per-account rule option.
export function accountStatus(acc: Account, trades: Trade[], today: string): AccountStatus {
  let balance = acc.startBalance
  let peak = acc.startBalance
  let breached: AccountStatus['breached'] = null
  const daily = new Map<string, number>()
  for (const t of [...trades].sort(byTime)) {
    const p = pnl(t)
    balance = round2(balance + p)
    peak = Math.max(peak, balance)
    const day = round2((daily.get(dayKey(t)) ?? 0) + p)
    daily.set(dayKey(t), day)
    if (!breached && balance <= Math.min(peak - acc.trailingDrawdown, acc.startBalance)) breached = 'drawdown'
    if (!breached && acc.dailyLossLimit > 0 && -day >= acc.dailyLossLimit) breached = 'daily-loss'
  }
  const threshold = round2(Math.min(peak - acc.trailingDrawdown, acc.startBalance))
  const dailyLossUsed = round2(Math.max(0, -(daily.get(today) ?? 0)))
  return {
    balance,
    peak,
    threshold,
    distanceToDrawdown: round2(balance - threshold),
    dailyLossUsed,
    dailyLossLeft: round2(Math.max(0, acc.dailyLossLimit - dailyLossUsed)),
    breached: breached ?? (balance <= threshold ? 'drawdown' : null),
  }
}

// Sessions in New York time: Asia 18:00–02:00, London 02:00–09:30, NY AM 09:30–12:00, NY PM 12:00–18:00
export function sessionFor(entryTime: string): Session {
  const h = Number(entryTime.slice(11, 13))
  const m = Number(entryTime.slice(14, 16))
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(entryTime)) return 'NY AM'
  const mins = h * 60 + m
  if (mins >= 18 * 60 || mins < 2 * 60) return 'Asia'
  if (mins < 9 * 60 + 30) return 'London'
  if (mins < 12 * 60) return 'NY AM'
  return 'NY PM'
}

export const isWin = (t: Trade) => pnl(t) > 0

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Checks a trade from an untrusted source (a backup file) and fills optional fields. Returns null if unusable. */
export function sanitizeTrade(raw: unknown): Trade | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  const exits = t.exits
  if (
    !['backtest', 'paper', 'prop'].includes(t.workspace as string) ||
    !(t.instrument as string in POINT_VALUE) ||
    (t.side !== 'long' && t.side !== 'short') ||
    typeof t.entryTime !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t.entryTime) ||
    !isNum(t.entry) || !isNum(t.stop) || !isNum(t.contracts) ||
    !Array.isArray(exits) || !exits.every((e) => e && isNum(e.price) && isNum(e.contracts))
  ) return null
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const optNum = (v: unknown) => (isNum(v) ? v : undefined)
  return {
    id: isNum(t.id) ? t.id : undefined,
    workspace: t.workspace as Workspace,
    accountId: optNum(t.accountId),
    instrument: t.instrument as Instrument,
    side: t.side,
    entryTime: t.entryTime,
    session: SESSIONS.includes(t.session as Session) ? (t.session as Session) : sessionFor(t.entryTime),
    entry: t.entry,
    contracts: t.contracts,
    exits: exits.map((e) => ({ price: e.price, contracts: e.contracts, time: s(e.time) })),
    mfe: optNum(t.mfe),
    mae: optNum(t.mae),
    setup: s(t.setup),
    stop: t.stop,
    stopReason: s(t.stopReason),
    target: optNum(t.target),
    targetReason: s(t.targetReason),
    checklist: strs(t.checklist),
    emotions: strs(t.emotions),
    emotionNotes: s(t.emotionNotes),
    confluences: strs(t.confluences),
    confluenceNotes: s(t.confluenceNotes),
    movedToBE: t.movedToBE === true,
    trailedStop: t.trailedStop === true,
    managementNote: s(t.managementNote),
    verdict: (t.verdict as string) in VERDICT_LABEL ? (t.verdict as Verdict) : '',
    hindsight: s(t.hindsight),
    createdAt: isNum(t.createdAt) ? t.createdAt : Date.now(),
  }
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}
