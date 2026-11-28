import { describe, expect, it } from 'vitest'
import { accountStatus, dayKey, equityCurve, nyNow, pnl, risk, rMultiple, sanitizeTrade, sessionFor, stats, type Account, type Trade } from './calc'

const base: Trade = {
  workspace: 'prop', instrument: 'NQ', side: 'long', entryTime: '2026-11-27T09:45', session: 'NY AM',
  entry: 20000, contracts: 2, exits: [{ price: 20010, contracts: 2, time: '' }], setup: '', stop: 19990,
  stopReason: '', targetReason: '', checklist: [], emotions: [], emotionNotes: '', confluences: [],
  confluenceNotes: '', movedToBE: false, trailedStop: false, managementNote: '', verdict: '', hindsight: '',
  createdAt: 0,
}
const t = (o: Partial<Trade>): Trade => ({ ...base, ...o })

describe('pnl / risk / R', () => {
  it('long NQ: 10 pts x $20 x 2 = $400', () => expect(pnl(base)).toBe(400))
  it('short loses when price rises', () => expect(pnl(t({ side: 'short' }))).toBe(-400))
  it('partial exits sum each leg', () => {
    const tr = t({ instrument: 'MNQ', contracts: 3, exits: [{ price: 20010, contracts: 2, time: '' }, { price: 19995, contracts: 1, time: '' }] })
    expect(pnl(tr)).toBe(10 * 2 * 2 - 5 * 2 * 1) // 30
  })
  it('risk uses stop distance x point value x contracts', () => expect(risk(base)).toBe(400))
  it('R = pnl / risk', () => expect(rMultiple(base)).toBe(1))
  it('R is null when stop equals entry', () => expect(rMultiple(t({ stop: 20000 }))).toBeNull())
  it('ES and MES point values', () => {
    expect(pnl(t({ instrument: 'ES', contracts: 1, exits: [{ price: 20001, contracts: 1, time: '' }] }))).toBe(50)
    expect(pnl(t({ instrument: 'MES', contracts: 1, exits: [{ price: 20001.25, contracts: 1, time: '' }] }))).toBe(6.25)
  })
})

describe('stats', () => {
  const trades = [base, t({ exits: [{ price: 19995, contracts: 2, time: '' }] })] // +400, -200
  it('aggregates', () => {
    expect(stats(trades)).toEqual({ count: 2, net: 200, winRate: 0.5, profitFactor: 2, avgR: 0.25, expectancy: 100 })
  })
  it('empty set', () => expect(stats([])).toEqual({ count: 0, net: 0, winRate: 0, profitFactor: 0, avgR: null, expectancy: 0 }))
  it('no losses -> infinite profit factor', () => expect(stats([base]).profitFactor).toBe(Infinity))
  it('equity curve is cumulative and time-sorted', () => {
    const later = t({ entryTime: '2026-11-28T10:00', exits: [{ price: 19995, contracts: 2, time: '' }] })
    expect(equityCurve([later, base]).map((p) => p.equity)).toEqual([400, 200])
  })
})

describe('accountStatus', () => {
  const acc: Account = { name: 'A', firm: 'X', size: 50000, phase: 'eval', startBalance: 50000, dailyLossLimit: 1000, trailingDrawdown: 2000 }
  const win = (d: string, pts: number) => t({ entryTime: d, contracts: 1, exits: [{ price: 20000 + pts, contracts: 1, time: '' }] })

  it('trails the peak', () => {
    const s = accountStatus(acc, [win('2026-11-26T10:00', 50)], '2026-11-27') // +1000
    expect(s).toMatchObject({ balance: 51000, peak: 51000, threshold: 49000, distanceToDrawdown: 2000, breached: null })
  })
  it('locks at the start balance once peak passes start + drawdown', () => {
    const s = accountStatus(acc, [win('2026-11-26T10:00', 150), win('2026-11-27T10:00', -40)], '2026-11-27') // +3000, -800
    expect(s).toMatchObject({ balance: 52200, threshold: 50000, distanceToDrawdown: 2200, dailyLossUsed: 800, dailyLossLeft: 200, breached: null })
  })
  it('flags a drawdown breach', () => {
    expect(accountStatus({ ...acc, dailyLossLimit: 5000 }, [win('2026-11-26T10:00', -100)], '2026-11-27').breached).toBe('drawdown') // -2000
  })
  it('flags a daily loss breach on a past day', () => {
    const s = accountStatus(acc, [win('2026-11-25T10:00', 200), win('2026-11-26T10:00', -30), win('2026-11-26T11:00', -25)], '2026-11-27') // +4000, -600, -500
    expect(s.breached).toBe('daily-loss')
    expect(s.dailyLossUsed).toBe(0) // nothing traded "today"
  })
  it('counts evening trades toward the next trading day', () => {
    const s = accountStatus(acc, [win('2026-11-26T19:00', -30)], '2026-11-27') // -600 at 7pm ET
    expect(s.dailyLossUsed).toBe(600)
  })
})

describe('time handling (New York wall-clock)', () => {
  it.each([
    ['2026-11-27T09:45', 'NY AM'],
    ['2026-11-27T13:30', 'NY PM'],
    ['2026-11-27T03:00', 'London'],
    ['2026-11-27T20:00', 'Asia'],
    ['2026-11-27T01:59', 'Asia'],
    ['garbage', 'NY AM'],
  ])('sessionFor %s -> %s', (time, s) => expect(sessionFor(time)).toBe(s))

  it('dayKey rolls 18:00+ into the next day, across month ends', () => {
    expect(dayKey({ entryTime: '2026-11-27T17:59' })).toBe('2026-11-27')
    expect(dayKey({ entryTime: '2026-11-30T18:00' })).toBe('2026-12-01')
  })
  it('nyNow converts to New York time', () => {
    expect(nyNow(new Date('2026-11-27T14:45:00Z'))).toBe('2026-11-27T09:45') // EST
    expect(nyNow(new Date('2026-07-01T14:45:00Z'))).toBe('2026-07-01T10:45') // EDT
  })
})

describe('sanitizeTrade', () => {
  it('keeps a valid trade', () => expect(sanitizeTrade(base)).toEqual(base))
  it('fills missing optional fields', () => {
    const { emotions, hindsight, checklist, ...partial } = base
    expect(sanitizeTrade(partial)).toMatchObject({ emotions: [], hindsight: '', checklist: [] })
  })
  it.each([
    ['missing exits', { ...base, exits: undefined }],
    ['bad exit', { ...base, exits: [{ price: 'x', contracts: 1 }] }],
    ['unknown instrument', { ...base, instrument: 'CL' }],
    ['bad workspace', { ...base, workspace: 'live' }],
    ['string entry', { ...base, entry: '20000' }],
    ['not an object', 42],
  ])('rejects %s', (_, t) => expect(sanitizeTrade(t)).toBeNull())
})
