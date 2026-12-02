import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addTradesFromFiles, clearAll, db } from './db'

const trade = {
  workspace: 'prop', account: 'Apex 50K #1', instrument: 'NQ', side: 'long', entryTime: '2026-12-02T09:45',
  entry: 21000, stop: 20980, target: 21060, contracts: 1, exits: [{ price: 21060, contracts: 1, time: '2026-12-02T10:20' }],
  confluences: ['FVG'], screenshots: ['nq.png'],
}
const json = (trades: unknown[]) => new File([JSON.stringify({ app: 'trading-journal-trades', trades })], 'trades.json', { type: 'application/json' })
const png = new File([new Uint8Array([137, 80, 78, 71])], 'NQ.png', { type: 'image/png' })

describe('addTradesFromFiles', () => {
  beforeEach(async () => {
    await clearAll()
    await db.accounts.add({ name: 'Apex 50K #1', firm: 'Apex', size: 50000, phase: 'eval', startBalance: 50000, dailyLossLimit: 1000, trailingDrawdown: 2500 })
    await db.trades.add({ ...trade, workspace: 'backtest', entryTime: '2026-11-01T10:00', emotions: [] } as never) // existing data must survive
  })

  it('adds trades, links the account and attaches screenshots by file name', async () => {
    expect(await addTradesFromFiles([json([trade]), png])).toEqual({ added: 1, skipped: 0 })
    const added = (await db.trades.where('workspace').equals('prop').toArray())[0]
    const accountId = (await db.accounts.toArray())[0].id
    expect(added).toMatchObject({ accountId, entry: 21000, confluences: ['FVG'], session: 'NY AM', emotions: [] })
    expect(await db.shots.where('tradeId').equals(added.id!).count()).toBe(1)
    expect(await db.trades.count()).toBe(2)
  })

  it('skips trades already in the journal', async () => {
    await addTradesFromFiles([json([trade]), png])
    expect(await addTradesFromFiles([json([trade]), png])).toEqual({ added: 0, skipped: 1 })
    expect(await db.trades.count()).toBe(2)
  })

  it('adds nothing when any trade has a problem', async () => {
    const bad = [trade, { ...trade, entryTime: '2026-12-02T11:00', account: 'Nope' }, { ...trade, entry: 'x' }]
    await expect(addTradesFromFiles([json(bad), png])).rejects.toThrow(/Nothing was added[\s\S]*Trade 2[\s\S]*Trade 3/)
    await expect(addTradesFromFiles([json([trade])])).rejects.toThrow(/screenshot "nq.png"/)
    expect(await db.trades.count()).toBe(1)
  })

  it('rejects a full backup or a missing json', async () => {
    const backup = new File([JSON.stringify({ app: 'trading-journal', trades: [] })], 'b.json')
    await expect(addTradesFromFiles([backup])).rejects.toThrow(/not a trades file/)
    await expect(addTradesFromFiles([png])).rejects.toThrow(/exactly one/)
  })
})
