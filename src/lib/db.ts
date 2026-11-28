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
