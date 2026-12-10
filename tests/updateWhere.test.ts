import { describe, it, before, beforeEach, after } from 'node:test'
import assert from 'node:assert'
import { createOQL, updateWhereSchema, type OQL } from './setup.ts'

const seedStatements = [
  'DELETE FROM upd_labels',
  'DELETE FROM upd_steps',
  'DELETE FROM upd_trips',
  'DELETE FROM upd_zones',
  'DELETE FROM upd_accounts',
  "INSERT INTO upd_accounts (id, name) VALUES (1, 'North'), (2, 'South')",
  "INSERT INTO upd_zones (id, name, account) VALUES (1, 'Downtown', 1), (2, 'Airport', 1), (3, 'Harbour', 2)",
  `INSERT INTO upd_trips (id, ref, state, seats, notes, zone_id) VALUES
    (1, 'A', 'PENDING', 1, NULL, 1),
    (2, 'B', 'CONFIRMED', 2, NULL, 1),
    (3, 'C', 'COMPLETED', 3, NULL, 1),
    (4, 'D', 'PENDING', 4, NULL, 2),
    (5, 'E', 'REQUESTED', 5, NULL, 3),
    (6, 'F', 'CANCELLED', 6, NULL, NULL)`,
  "INSERT INTO upd_steps (id, trip, stop) VALUES (1, 1, 'X'), (2, 3, 'Y'), (3, 5, 'X')",
  "INSERT INTO upd_labels (trip, label) VALUES (1, 'old'), (2, 'old'), (3, 'keep')",
]

const activeStates = "('PENDING', 'REQUESTED', 'SCHEDULED', 'CONFIRMED')"

// The motivating condition as the AST a query's filter carries: &zone = 1 AND state IN (...)
const zoneAndActiveAST = {
  kind: 'infix',
  op: 'AND',
  left: { kind: 'infix', op: '=', left: { kind: 'ref', ids: ['zone'] }, right: { kind: 'int', v: 1 } },
  right: {
    kind: 'in',
    op: 'IN',
    left: { kind: 'attr', ids: ['state'] },
    values: ['PENDING', 'REQUESTED', 'SCHEDULED', 'CONFIRMED'].map(state => ({ kind: 'str', v: state })),
  },
}

interface TripRow {
  id: number
  ref: string
  state: string
  seats: number
  notes: string | null
  data: unknown
  zone: { id: number } | null
}

describe('updateWhere', () => {
  let oql: OQL

  async function snapshot(): Promise<TripRow[]> {
    return oql.queryMany<TripRow>('trips { id ref state seats notes data zone { id } } <id>')
  }

  async function zones(): Promise<Record<string, number | null>> {
    const rows = await snapshot()

    return Object.fromEntries(rows.map(row => [row.ref, row.zone === null ? null : row.zone.id]))
  }

  before(async () => {
    oql = await createOQL(updateWhereSchema)
  })

  beforeEach(async () => {
    for (const statement of seedStatements) await oql.raw(statement)
  })

  after(() => {
    oql.close?.()
  })

  it('updates exactly the matching rows and returns the count', async () => {
    const count = await oql
      .entity('trips')
      .updateWhere(`&zone = :zone AND state IN ${activeStates}`, { zone: 1 }, { zone: null })

    assert.strictEqual(count, 2)

    const result = await zones()

    assert.deepStrictEqual(result, { A: null, B: null, C: 1, D: 2, E: 3, F: null })
  })

  it('produces the same result from the AST form as from the string form', async () => {
    const stringCount = await oql
      .entity('trips')
      .updateWhere(`&zone = :zone AND state IN ${activeStates}`, { zone: 1 }, { zone: null, notes: 'cleared' })
    const stringResult = await snapshot()

    for (const statement of seedStatements) await oql.raw(statement)

    const astCount = await oql.entity('trips').updateWhereAST(zoneAndActiveAST, { zone: null, notes: 'cleared' })
    const astResult = await snapshot()

    assert.strictEqual(astCount, stringCount)
    assert.deepStrictEqual(astResult, stringResult)
  })

  it('binds string, number and array parameters', async () => {
    const count = await oql
      .entity('trips')
      .updateWhere(
        'state IN :states AND seats >= :seats AND ref != :ref',
        { states: ['PENDING', 'REQUESTED'], seats: 2, ref: "E'" },
        { notes: "it's" },
      )

    assert.strictEqual(count, 2)

    const rows = await snapshot()

    assert.deepStrictEqual(
      rows.filter(row => row.notes !== null).map(row => [row.ref, row.notes]),
      [['D', "it's"], ['E', "it's"]],
    )
  })

  it('updates multiple columns', async () => {
    const count = await oql
      .entity('trips')
      .updateWhere('state = :state', { state: 'PENDING' }, { seats: 9, notes: 'n' })

    assert.strictEqual(count, 2)

    const rows = await snapshot()

    assert.deepStrictEqual(
      rows.map(row => [row.ref, row.seats, row.notes]),
      [['A', 9, 'n'], ['B', 2, null], ['C', 3, null], ['D', 9, 'n'], ['E', 5, null], ['F', 6, null]],
    )
  })

  it('reduces a many-to-one entity object to its primary key', async () => {
    const count = await oql.entity('trips').updateWhere("ref = 'F'", {}, { zone: { id: 3, name: 'Harbour' } })

    assert.strictEqual(count, 1)

    const result = await zones()

    assert.strictEqual(result.F, 3)
  })

  it('writes JSON values the way update does', async () => {
    const value = { role: 'admin', tags: ['a', 'b'] }

    await oql.entity('trips').update(1, { data: value })

    const count = await oql.entity('trips').updateWhere('id = 2', {}, { data: value })

    assert.strictEqual(count, 1)

    const rows = await snapshot()

    assert.deepStrictEqual(rows[1].data, rows[0].data)
    assert.deepStrictEqual(rows[1].data, value)
  })

  it('supports OR, NOT and IS NULL', async () => {
    const count = await oql
      .entity('trips')
      .updateWhere(
        "&zone IS NULL OR NOT (state = 'PENDING' OR state = 'COMPLETED' OR state = 'REQUESTED')",
        {},
        { notes: 'x' },
      )

    assert.strictEqual(count, 2)

    const rows = await snapshot()

    assert.deepStrictEqual(
      rows.filter(row => row.notes === 'x').map(row => row.ref),
      ['B', 'F'],
    )
  })

  it('returns 0 and changes nothing when no row matches', async () => {
    const before = await snapshot()
    const stringCount = await oql.entity('trips').updateWhere('&zone = :zone', { zone: 99 }, { notes: 'never' })
    const astCount = await oql.entity('trips').updateWhereAST(
      { kind: 'infix', op: '=', left: { kind: 'attr', ids: ['state'] }, right: { kind: 'str', v: 'NONE' } },
      { notes: 'never' },
    )
    const after = await snapshot()

    assert.strictEqual(stringCount, 0)
    assert.strictEqual(astCount, 0)
    assert.deepStrictEqual(after, before)
  })

  it('supports EXISTS subqueries correlated to the updated row', async () => {
    const stringCount = await oql.entity('trips').updateWhere("EXISTS (steps [stop = 'X'])", {}, { notes: 'string' })

    assert.strictEqual(stringCount, 2)

    const astCount = await oql.entity('trips').updateWhereAST(
      {
        kind: 'exists',
        source: 'steps',
        select: { kind: 'infix', op: '=', left: { kind: 'attr', ids: ['stop'] }, right: { kind: 'str', v: 'Y' } },
      },
      { notes: 'ast' },
    )

    assert.strictEqual(astCount, 1)

    const rows = await snapshot()

    assert.deepStrictEqual(
      rows.map(row => [row.ref, row.notes]),
      [['A', 'string'], ['B', null], ['C', 'ast'], ['D', null], ['E', 'string'], ['F', null]],
    )
  })

  it('updates an entity without a primary key', async () => {
    const count = await oql.entity('labels').updateWhere('label = :label', { label: 'old' }, { label: 'new' })

    assert.strictEqual(count, 2)

    const rows = await oql.queryMany<{ label: string }>('labels { label } <label>')

    assert.deepStrictEqual(
      rows.map(row => row.label),
      ['keep', 'new', 'new'],
    )
  })

  describe('validation', () => {
    async function assertUnchanged(action: () => Promise<unknown>, message: RegExp): Promise<void> {
      const before = await snapshot()

      await assert.rejects(action, message)

      const after = await snapshot()

      assert.deepStrictEqual(after, before)
    }

    it('rejects a primary key change, as update does', async () => {
      await assert.rejects(
        async () => oql.entity('trips').update(1, { id: 9 }),
        /^java.lang.RuntimeException: update: primary key .* cannot be changed: 1$/,
      )
      await assertUnchanged(
        async () => oql.entity('trips').updateWhere('id = 1', {}, { id: 9 }),
        /^java.lang.RuntimeException: updateWhere: primary key .* cannot be changed$/,
      )
      await assertUnchanged(
        async () => oql.entity('trips').updateWhereAST({ kind: 'bool', v: 'TRUE' }, { id: 9 }),
        /^java.lang.RuntimeException: updateWhere: primary key .* cannot be changed$/,
      )
    })

    it('rejects extrinsic properties, as update does', async () => {
      const message = /^java.lang.RuntimeException: extrinsic properties not found in entity 'trips': 'bogus'$/

      await assert.rejects(async () => oql.entity('trips').update(1, { bogus: 1 }), message)
      await assertUnchanged(async () => oql.entity('trips').updateWhere('id = 1', {}, { bogus: 1 }), message)
      await assertUnchanged(async () => oql.entity('trips').updateWhere('id = 1', {}, { steps: [] }), /'steps'/)
    })

    it('rejects an empty update, including one whose values are all undefined, as update does', async () => {
      await assert.rejects(
        async () => oql.entity('trips').update(1, {}),
        /^java.lang.RuntimeException: update: empty update: 1$/,
      )
      await assertUnchanged(
        async () => oql.entity('trips').updateWhere('id = 1', {}, {}),
        /^java.lang.RuntimeException: updateWhere: empty update$/,
      )
      await assertUnchanged(
        async () => oql.entity('trips').updateWhere('id = 1', {}, { notes: undefined }),
        /^java.lang.RuntimeException: updateWhere: empty update$/,
      )
    })

    it('drops undefined values alongside defined ones', async () => {
      const count = await oql.entity('trips').updateWhere('id = 1', {}, { notes: 'kept', seats: undefined })

      assert.strictEqual(count, 1)

      const rows = await snapshot()

      assert.deepStrictEqual([rows[0].notes, rows[0].seats], ['kept', 1])
    })

    it('rejects a condition that traverses a many-to-one relation', async () => {
      const message = /updateWhere: condition on entity 'trips' traverses a many-to-one relation/

      await assertUnchanged(
        async () => oql.entity('trips').updateWhere("zone.account.name = 'North'", {}, { notes: 'x' }),
        message,
      )
      await assertUnchanged(
        async () => oql.entity('trips').updateWhere('&zone.account = 1', {}, { notes: 'x' }),
        message,
      )
      await assertUnchanged(
        async () =>
          oql.entity('trips').updateWhereAST(
            { kind: 'infix', op: '=', left: { kind: 'attr', ids: ['zone', 'id'] }, right: { kind: 'int', v: 1 } },
            { notes: 'x' },
          ),
        message,
      )
      await assertUnchanged(
        async () =>
          oql.entity('trips').updateWhere("EXISTS (steps [^trips.zone.name = 'Downtown'])", {}, { notes: 'x' }),
        message,
      )
    })

    it('rejects an unknown attribute and a malformed condition', async () => {
      const message = /error executing query/

      await assertUnchanged(async () => oql.entity('trips').updateWhere('bogus = 1', {}, { notes: 'x' }), message)
      await assertUnchanged(async () => oql.entity('trips').updateWhere('state = ', {}, { notes: 'x' }), message)
    })
  })
})
