import Dexie, { type EntityTable } from 'dexie'
import { sanitizeTrade, type Account, type Trade } from './calc'

export interface Shot { id?: number; tradeId: number; blob: Blob }
export interface Setting { key: string; value: unknown }

export const db = new Dexie('trading-journal') as Dexie & {
  trades: EntityTable<Trade, 'id'>
  shots: EntityTable<Shot, 'id'>
  accounts: EntityTable<Account, 'id'>
  settings: EntityTable<Setting, 'key'>
}
db.version(1).stores({
  trades: '++id, workspace, accountId, entryTime',
  shots: '++id, tradeId',
  accounts: '++id',
  settings: 'key',
})

export type ListKey = 'emotions' | 'confluences' | 'checklist' | 'setups'
export const DEFAULT_LISTS: Record<ListKey, string[]> = {
  emotions: ['Calm', 'Confident', 'FOMO', 'Fear', 'Greed', 'Revenge', 'Impatient', 'Bored', 'Hesitant'],
  confluences: ['HTF bias', 'Liquidity sweep', 'FVG', 'Order block', 'BOS / CHoCH', 'Key level', 'SMT', 'VWAP', 'Killzone'],
  checklist: ['HTF bias aligned', 'Waited for confirmation', 'Stop at a logical level', 'Risk within plan', 'No major news'],
  setups: ['NY open sweep', 'London continuation', 'Trend pullback'],
}

export async function getList(key: ListKey): Promise<string[]> {
  return ((await db.settings.get(key))?.value as string[] | undefined) ?? DEFAULT_LISTS[key]
}
export const setList = (key: ListKey, value: string[]) => db.settings.put({ key, value })

export async function deleteTrade(id: number) {
  await db.transaction('rw', db.trades, db.shots, async () => {
    await db.shots.where('tradeId').equals(id).delete()
    await db.trades.delete(id)
  })
}

// ---------- backup ----------
const BACKUP_VERSION = 1
interface Backup {
  app: 'trading-journal'
  version: number
  exportedAt: string
  trades: Trade[]
  accounts: Account[]
  settings: Setting[]
  shots: { id?: number; tradeId: number; dataUrl: string }[]
}

const toDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

export async function exportBackup(): Promise<Blob> {
  const [trades, accounts, settings, shots] = await Promise.all([
    db.trades.toArray(), db.accounts.toArray(), db.settings.toArray(), db.shots.toArray(),
  ])
  const data: Backup = {
    app: 'trading-journal', version: BACKUP_VERSION, exportedAt: new Date().toISOString(),
    trades, accounts, settings: settings.filter((s) => s.key !== 'lastBackup'),
    shots: await Promise.all(shots.map(async (s) => ({ id: s.id, tradeId: s.tradeId, dataUrl: await toDataUrl(s.blob) }))),
  }
  await db.settings.put({ key: 'lastBackup', value: Date.now() })
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

/** Replaces ALL current data with the backup. Throws on an invalid file before touching anything. */
export async function importBackup(file: File) {
  let data: Backup
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('That file is not valid JSON.')
  }
  if (data?.app !== 'trading-journal' || !Array.isArray(data.trades) || !Array.isArray(data.shots))
    throw new Error('That file is not a Trading Journal backup.')
  if (data.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app.')
  // validate everything before clearing anything, so a bad file never wipes the current data
  const trades = data.trades.map(sanitizeTrade)
  const badTrades = trades.filter((t) => !t).length
  if (badTrades) throw new Error(`${badTrades} trade(s) in this backup are damaged. Nothing was imported.`)
  const accounts = data.accounts ?? []
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  if (!Array.isArray(accounts) || !accounts.every((a) => a && typeof a.name === 'string' && num(a.startBalance) && num(a.dailyLossLimit) && num(a.trailingDrawdown)))
    throw new Error('The accounts in this backup are damaged. Nothing was imported.')
  if (!data.shots.every((s) => s && num(s.tradeId) && typeof s.dataUrl === 'string' && s.dataUrl.startsWith('data:image/')))
    throw new Error('The screenshots in this backup are damaged. Nothing was imported.')
  const settings = (Array.isArray(data.settings) ? data.settings : []).filter((s) => s && typeof s.key === 'string')
  const shots = await Promise.all(
    data.shots.map(async (s) => ({ id: s.id, tradeId: s.tradeId, blob: await (await fetch(s.dataUrl)).blob() })),
  )
  await db.transaction('rw', [db.trades, db.shots, db.accounts, db.settings], async () => {
    await Promise.all([db.trades.clear(), db.shots.clear(), db.accounts.clear(), db.settings.clear()])
    await db.trades.bulkAdd(trades as Trade[])
    await db.accounts.bulkAdd(accounts)
    await db.settings.bulkAdd(settings)
    await db.shots.bulkAdd(shots)
    await db.settings.put({ key: 'lastBackup', value: Date.now() })
  })
}

/**
 * Adds trades from a "trading-journal-trades" JSON file without touching existing data.
 * Format: { app: 'trading-journal-trades', trades: [{ ...Trade fields, account?: 'Prop account name',
 * screenshots?: ['file.png' | 'data:image/...'] }] }. Screenshot file names are matched against the
 * image files picked alongside the JSON. Trades already in the journal (same workspace, instrument,
 * entry time and price) are skipped, so importing the same file twice is safe.
 */
export async function addTradesFromFiles(files: File[]): Promise<{ added: number; skipped: number }> {
  const jsons = files.filter((f) => f.name.toLowerCase().endsWith('.json'))
  const images = new Map(files.filter((f) => f.type.startsWith('image/')).map((f) => [f.name.toLowerCase(), f]))
  if (jsons.length !== 1) throw new Error('Pick exactly one .json trades file (plus any screenshots it names).')
  let data: { app?: string; trades?: unknown }
  try {
    data = JSON.parse(await jsons[0].text())
  } catch {
    throw new Error('That file is not valid JSON.')
  }
  if (data?.app !== 'trading-journal-trades' || !Array.isArray(data.trades))
    throw new Error('That is not a trades file. (To restore a full backup, use Import backup.)')

  const accounts = await db.accounts.toArray()
  const accountId = new Map(accounts.map((a) => [a.name.trim().toLowerCase(), a.id!]))
  const problems: string[] = []
  const prepared: { trade: Trade; shots: Blob[] }[] = []

  // validate every trade and resolve every screenshot before writing anything
  for (const [i, raw] of (data.trades as Record<string, unknown>[]).entries()) {
    const n = `Trade ${i + 1}`
    const trade = sanitizeTrade(raw)
    if (!trade) { problems.push(`${n} is missing required fields (workspace, instrument, side, entryTime, entry, stop, contracts, exits).`); continue }
    delete trade.id
    trade.accountId = undefined
    if (trade.workspace === 'prop') {
      const name = typeof raw.account === 'string' ? raw.account.trim().toLowerCase() : ''
      trade.accountId = accountId.get(name)
      if (!trade.accountId) { problems.push(`${n}: no prop account named "${raw.account ?? ''}". Add it on the Accounts page first.`); continue }
    }
    const shots: Blob[] = []
    for (const s of Array.isArray(raw.screenshots) ? raw.screenshots : []) {
      if (typeof s === 'string' && s.startsWith('data:image/')) shots.push(await (await fetch(s)).blob())
      else if (typeof s === 'string' && images.has(s.toLowerCase())) shots.push(images.get(s.toLowerCase())!)
      else problems.push(`${n}: screenshot "${s}" was not among the selected files.`)
    }
    prepared.push({ trade, shots })
  }
  if (problems.length) throw new Error(`Nothing was added.\n${problems.join('\n')}`)

  const sig = (t: Trade) => [t.workspace, t.instrument, t.entryTime, t.entry].join('|')
  const existing = new Set((await db.trades.toArray()).map(sig))
  let added = 0
  await db.transaction('rw', db.trades, db.shots, async () => {
    for (const { trade, shots } of prepared) {
      if (existing.has(sig(trade))) continue
      existing.add(sig(trade))
      const id = await db.trades.add(trade)
      await db.shots.bulkAdd(shots.map((blob) => ({ tradeId: id!, blob })))
      added++
    }
  })
  return { added, skipped: prepared.length - added }
}

export async function clearAll() {
  await db.transaction('rw', [db.trades, db.shots, db.accounts, db.settings], () =>
    Promise.all([db.trades.clear(), db.shots.clear(), db.accounts.clear(), db.settings.clear()]),
  )
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
