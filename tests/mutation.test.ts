import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createOQL, mixedCaseSchema, mutationSchema, nonIntegerPKSchema, typedBulkSchema, type OQL } from './setup.ts'

describe('OQL mutations', () => {
  let oql: OQL

  before(async () => {
    oql = await createOQL(mutationSchema)
  })

  after(() => {
    oql.close?.()
  })

  describe('insert', () => {
    it('should insert a new record and return it with correct structure', async () => {
      const user = await oql.entity('users').insert({
        name: 'TestInsert',
        email: 'test@example.com',
        active: true
      })

      assert.strictEqual(typeof user.id, 'number')
      assert.deepStrictEqual(
        { name: user.name, email: user.email, active: user.active },
        { name: 'TestInsert', email: 'test@example.com', active: true }
      )

      // Cleanup
      await oql.entity('users').delete(user.id)
    })

    it('should insert with null values', async () => {
      const user = await oql.entity('users').insert({
        name: 'NullEmail',
        email: null,
        active: true
      })

      assert.strictEqual(typeof user.id, 'number')
      assert.deepStrictEqual(
        { name: user.name, email: user.email, active: user.active },
        { name: 'NullEmail', email: null, active: true }
      )

      // Cleanup
      await oql.entity('users').delete(user.id)
    })

    it('should insert with boolean false', async () => {
      const user = await oql.entity('users').insert({
        name: 'InactiveUser',
        email: 'inactive@example.com',
        active: false
      })

      assert.strictEqual(typeof user.id, 'number')
      assert.deepStrictEqual(
        { name: user.name, email: user.email, active: user.active },
        { name: 'InactiveUser', email: 'inactive@example.com', active: false }
      )

      // Verify persistence
      const fetched = await oql.queryOne('users { name email active } [id = :id]', { id: user.id })
      assert.deepStrictEqual(fetched, { name: 'InactiveUser', email: 'inactive@example.com', active: false })

      // Cleanup
      await oql.entity('users').delete(user.id)
    })

    it('should insert with empty string', async () => {
      const user = await oql.entity('users').insert({
        name: '',
        email: 'empty@example.com',
        active: true
      })

      assert.strictEqual(typeof user.id, 'number')
      assert.deepStrictEqual(
        { name: user.name, email: user.email, active: user.active },
        { name: '', email: 'empty@example.com', active: true }
      )

      // Cleanup
      await oql.entity('users').delete(user.id)
    })

    it('should insert record with foreign key reference', async () => {
      // Insert a post referencing Alice (id=1)
      const post = await oql.entity('posts').insert({
        title: 'Test Post',
        body: 'Test content',
        author: 1
      })

      assert.strictEqual(typeof post.id, 'number')
      assert.strictEqual(post.title, 'Test Post')
      assert.strictEqual(post.body, 'Test content')

      // Verify relationship
      const fetched = await oql.queryOne('posts { title body author { name } } [id = :id]', { id: post.id })
      assert.deepStrictEqual(fetched, {
        title: 'Test Post',
        body: 'Test content',
        author: { name: 'Alice' }
      })

      // Cleanup
      await oql.entity('posts').delete(post.id)
    })

    it('should insert record with null foreign key', async () => {
      const post = await oql.entity('posts').insert({
        title: 'Orphan Post',
        body: 'No author',
        author: null
      })

      assert.strictEqual(typeof post.id, 'number')
      assert.strictEqual(post.title, 'Orphan Post')
      assert.strictEqual(post.body, 'No author')

      // Verify null relationship
      const fetched = await oql.queryOne('posts { title body author { name } } [id = :id]', { id: post.id })
      assert.deepStrictEqual(fetched, {
        title: 'Orphan Post',
        body: 'No author',
        author: null
      })

      // Cleanup
      await oql.entity('posts').delete(post.id)
    })
  })

  describe('update', () => {
    // Note: update() returns { pk, ...updatedFields } — only the fields passed to update,
    // not the full row. This is by design (see Mutation.scala). Use a follow-up query
    // to verify both updated and unchanged fields.

    it('should update a record and return it', async () => {
      const inserted = await oql.entity('users').insert({
        name: 'BeforeUpdate',
        email: 'before@example.com',
        active: true
      })

      const updated = await oql.entity('users').update(inserted.id, {
        name: 'AfterUpdate'
      })

      // update() returns PK + updated fields only
      assert.strictEqual(updated.id, inserted.id)
      assert.strictEqual(updated.name, 'AfterUpdate')

      // Verify full persistence: updated field changed, others unchanged
      const fetched = await oql.queryOne('users { name email active } [id = :id]', { id: inserted.id })
      assert.deepStrictEqual(fetched, { name: 'AfterUpdate', email: 'before@example.com', active: true })

      // Cleanup
      await oql.entity('users').delete(inserted.id)
    })

    it('should update multiple fields', async () => {
      const inserted = await oql.entity('users').insert({
        name: 'MultiUpdate',
        email: 'multi@example.com',
        active: true
      })

      const updated = await oql.entity('users').update(inserted.id, {
        name: 'MultiUpdated',
        active: false
      })

      // update() returns PK + updated fields only
      assert.strictEqual(updated.id, inserted.id)
      assert.strictEqual(updated.name, 'MultiUpdated')
      assert.strictEqual(updated.active, false)

      // Verify full persistence: both fields updated, email unchanged
      const fetched = await oql.queryOne('users { name email active } [id = :id]', { id: inserted.id })
      assert.deepStrictEqual(fetched, { name: 'MultiUpdated', email: 'multi@example.com', active: false })

      // Cleanup
      await oql.entity('users').delete(inserted.id)
    })

    it('should update a field to null', async () => {
      const inserted = await oql.entity('users').insert({
        name: 'HasEmail',
        email: 'has@example.com',
        active: true
      })

      const updated = await oql.entity('users').update(inserted.id, {
        email: null
      })

      // update() returns PK + updated fields only
      assert.strictEqual(updated.id, inserted.id)
      assert.strictEqual(updated.email, null)

      // Verify full persistence: email nulled, others unchanged
      const fetched = await oql.queryOne('users { name email active } [id = :id]', { id: inserted.id })
      assert.deepStrictEqual(fetched, { name: 'HasEmail', email: null, active: true })

      // Cleanup
      await oql.entity('users').delete(inserted.id)
    })

    it('should update boolean to false', async () => {
      const inserted = await oql.entity('users').insert({
        name: 'ActiveUser',
        email: 'active@example.com',
        active: true
      })

      const updated = await oql.entity('users').update(inserted.id, {
        active: false
      })

      // update() returns PK + updated fields only
      assert.strictEqual(updated.id, inserted.id)
      assert.strictEqual(updated.active, false)

      // Verify full persistence: active changed, others unchanged
      const fetched = await oql.queryOne('users { name email active } [id = :id]', { id: inserted.id })
      assert.deepStrictEqual(fetched, { name: 'ActiveUser', email: 'active@example.com', active: false })

      // Cleanup
      await oql.entity('users').delete(inserted.id)
    })

    it('should update foreign key relationship', async () => {
      const post = await oql.entity('posts').insert({
        title: 'Alices Post',
        body: 'Content',
        author: 1 // Alice
      })

      // Update to Bob (id=2)
      await oql.entity('posts').update(post.id, {
        author: 2
      })

      // Verify new relationship and that other fields unchanged
      const fetched = await oql.queryOne('posts { title body author { name } } [id = :id]', { id: post.id })
      assert.deepStrictEqual(fetched, {
        title: 'Alices Post',
        body: 'Content',
        author: { name: 'Bob' }
      })

      // Cleanup
      await oql.entity('posts').delete(post.id)
    })

    it('should update foreign key to null', async () => {
      const post = await oql.entity('posts').insert({
        title: 'Orphaning Post',
        body: 'Content',
        author: 1
      })

      // Remove author
      await oql.entity('posts').update(post.id, {
        author: null
      })

      // Verify null relationship and that other fields unchanged
      const fetched = await oql.queryOne('posts { title body author { name } } [id = :id]', { id: post.id })
      assert.deepStrictEqual(fetched, {
        title: 'Orphaning Post',
        body: 'Content',
        author: null
      })

      // Cleanup
      await oql.entity('posts').delete(post.id)
    })
  })

  describe('delete', () => {
    it('should delete a record', async () => {
      const user = await oql.entity('users').insert({
        name: 'ToDelete',
        email: 'delete@example.com',
        active: true
      })

      await oql.entity('users').delete(user.id)

      // Verify it's gone
      const found = await oql.queryOne('users { id } [id = :id]', { id: user.id })
      assert.strictEqual(found, undefined)
    })
  })

  describe('bulkDelete', () => {
    it('should delete multiple records', async () => {
      const u1 = await oql.entity('users').insert({ name: 'BulkDel1', email: null, active: true })
      const u2 = await oql.entity('users').insert({ name: 'BulkDel2', email: null, active: true })

      // Verify they exist before deleting
      const before = await oql.queryMany('users { id } [id IN :ids]', { ids: [u1.id, u2.id] })
      assert.strictEqual(before.length, 2)

      await oql.entity('users').bulkDelete([u1.id, u2.id])

      // Verify they're gone
      const remaining = await oql.queryMany('users { id } [id IN :ids]', { ids: [u1.id, u2.id] })
      assert.deepStrictEqual(remaining, [])
    })
  })

  describe('bulkUpdate', () => {
    it('should update multiple records', async () => {
      const u1 = await oql.entity('users').insert({ name: 'Bulk1', email: 'b1@test.com', active: true })
      const u2 = await oql.entity('users').insert({ name: 'Bulk2', email: 'b2@test.com', active: true })

      await oql.entity('users').bulkUpdate([
        [u1.id, { name: 'Bulk1Updated' }],
        [u2.id, { name: 'Bulk2Updated' }],
      ])

      const fetched1 = await oql.queryOne('users { name } [id = :id]', { id: u1.id })
      assert.strictEqual(fetched1.name, 'Bulk1Updated')

      const fetched2 = await oql.queryOne('users { name } [id = :id]', { id: u2.id })
      assert.strictEqual(fetched2.name, 'Bulk2Updated')

      await oql.entity('users').bulkDelete([u1.id, u2.id])
    })

    it('should update same fields across all records', async () => {
      const u1 = await oql.entity('users').insert({ name: 'BU1', email: 'bu1@test.com', active: true })
      const u2 = await oql.entity('users').insert({ name: 'BU2', email: 'bu2@test.com', active: true })

      await oql.entity('users').bulkUpdate([
        [u1.id, { name: 'BU1Updated', active: false }],
        [u2.id, { name: 'BU2Updated', active: false }],
      ])

      const fetched1 = await oql.queryOne('users { name email active } [id = :id]', { id: u1.id })
      assert.strictEqual(fetched1.name, 'BU1Updated')
      assert.strictEqual(fetched1.email, 'bu1@test.com') // unchanged
      assert.strictEqual(fetched1.active, false)

      const fetched2 = await oql.queryOne('users { name email active } [id = :id]', { id: u2.id })
      assert.strictEqual(fetched2.name, 'BU2Updated')
      assert.strictEqual(fetched2.email, 'bu2@test.com') // unchanged
      assert.strictEqual(fetched2.active, false)

      await oql.entity('users').bulkDelete([u1.id, u2.id])
    })
  })
})

describe('bulk mutations with non-integer primary keys', () => {
  let oql: OQL

  before(async () => {
    oql = await createOQL(nonIntegerPKSchema)
  })

  after(() => {
    oql.close?.()
  })

  it('bulkUpdate should update rows keyed by a text primary key', async () => {
    await oql.entity('codes').bulkUpdate([
      ['alpha', { label: 'FIRST' }],
      ['beta', { label: 'SECOND' }],
    ])

    const alpha = await oql.queryOne('codes { label } [code = :code]', { code: 'alpha' })
    assert.strictEqual(alpha.label, 'FIRST')

    const beta = await oql.queryOne('codes { label } [code = :code]', { code: 'beta' })
    assert.strictEqual(beta.label, 'SECOND')
  })

  it('bulkUpdate should update rows keyed by a uuid primary key', async () => {
    await oql.entity('tokens').bulkUpdate([
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { label: 'FIRST' }],
      ['bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb', { label: 'SECOND' }],
      ['11111111-1111-1111-1111-111111111111', { label: 'THIRD' }],
    ])

    const first = await oql.queryOne('tokens { label } [token = :token]', { token: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })
    assert.strictEqual(first.label, 'FIRST')

    const second = await oql.queryOne('tokens { label } [token = :token]', { token: 'bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb' })
    assert.strictEqual(second.label, 'SECOND')

    const third = await oql.queryOne('tokens { label } [token = :token]', { token: '11111111-1111-1111-1111-111111111111' })
    assert.strictEqual(third.label, 'THIRD')
  })
})

describe('bulkUpdate column typing', () => {
  let oql: OQL

  before(async () => {
    oql = await createOQL(typedBulkSchema)
  })

  after(() => {
    oql.close?.()
  })

  async function insertRecords(count: number): Promise<number[]> {
    const ids: number[] = []

    for (let index = 0; index < count; index++) {
      const record = await oql.entity('records').insert({ label: `record${index}` })

      ids.push(record.id)
    }

    return ids
  }

  it('writes a Date to a timestamp column the same way update does', async () => {
    const [updatedId, firstId, secondId] = await insertRecords(3)
    const at = new Date('2026-11-23T18:00:00.000Z')

    await oql.entity('records').update(updatedId, { at })
    await oql.entity('records').bulkUpdate([
      [firstId, { at }],
      [secondId, { at }],
    ])

    const updated = await oql.queryOne('records { at } [id = :id]', { id: updatedId })
    const first = await oql.queryOne('records { at } [id = :id]', { id: firstId })
    const second = await oql.queryOne('records { at } [id = :id]', { id: secondId })

    assert.ok(updated.at !== null && updated.at !== undefined)
    assert.strictEqual(new Date(first.at).getTime(), new Date(updated.at).getTime())
    assert.strictEqual(new Date(second.at).getTime(), new Date(updated.at).getTime())
  })

  it('writes a mix of Date and null to a timestamp column', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { at: new Date('2026-11-23T18:00:00.000Z') }],
      [secondId, { at: null }],
    ])

    const first = await oql.queryOne('records { at } [id = :id]', { id: firstId })
    const second = await oql.queryOne('records { at } [id = :id]', { id: secondId })

    assert.ok(first.at !== null && first.at !== undefined)
    assert.strictEqual(second.at, null)
  })

  it('writes a column that is null in every row', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { count: 5 }],
      [secondId, { count: 6 }],
    ])
    await oql.entity('records').bulkUpdate([
      [firstId, { count: null, at: null }],
      [secondId, { count: null, at: null }],
    ])

    const records = await oql.queryMany('records { count at } [id IN (:firstId, :secondId)] <id>', { firstId, secondId })

    assert.deepStrictEqual(records, [
      { count: null, at: null },
      { count: null, at: null },
    ])
  })

  it('writes integer, decimal, boolean, date and enum columns', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { count: 1, amount: 12.5, flag: true, day: '2026-11-23', priority: 'high' }],
      [secondId, { count: 2, amount: 0.25, flag: false, day: '2026-11-24', priority: 'low' }],
    ])

    const records = await oql.queryMany('records { count amount flag priority } [id IN (:firstId, :secondId)] <id>', {
      firstId,
      secondId,
    })

    assert.deepStrictEqual(
      records.map((record) => ({ ...record, amount: Number(record.amount) })),
      [
        { count: 1, amount: 12.5, flag: true, priority: 'high' },
        { count: 2, amount: 0.25, flag: false, priority: 'low' },
      ],
    )

    const days = await oql.queryMany('records { day } [id IN (:firstId, :secondId)] <id>', { firstId, secondId })

    assert.strictEqual(days.length, 2)
    assert.ok(days.every((record) => record.day !== null && record.day !== undefined))
  })

  it('writes a json column', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { data: { role: 'admin', tags: ['a', 'b'] } }],
      [secondId, { data: null }],
    ])

    const records = await oql.queryMany('records { data } [id IN (:firstId, :secondId)] <id>', { firstId, secondId })

    assert.deepStrictEqual(records, [{ data: { role: 'admin', tags: ['a', 'b'] } }, { data: null }])
  })

  it('writes a time column', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { startTime: '08:30:00' }],
      [secondId, { startTime: null }],
    ])

    const records = await oql.queryMany('records { startTime } [id IN (:firstId, :secondId)] <id>', { firstId, secondId })

    assert.strictEqual(records.length, 2)
    assert.strictEqual(String(records[0].startTime).slice(0, 5), '08:30')
    assert.strictEqual(records[1].startTime, null)
  })

  it('writes a many-to-one column given an id or an entity object', async () => {
    const [firstId, secondId] = await insertRecords(2)

    await oql.entity('records').bulkUpdate([
      [firstId, { owner: 1 }],
      [secondId, { owner: { id: 2 } }],
    ])

    const records = await oql.queryMany('records { owner { name } } [id IN (:firstId, :secondId)] <id>', {
      firstId,
      secondId,
    })

    assert.deepStrictEqual(records, [{ owner: { name: 'Alice' } }, { owner: { name: 'Bob' } }])
  })

  it('writes enum columns whose database type is named differently or is text', async () => {
    const first = await oql.entity('labels').insert({ tone: 'warm', stage: 'draft' })
    const second = await oql.entity('labels').insert({ tone: 'warm', stage: 'draft' })

    await oql.entity('labels').bulkUpdate([
      [first.id, { tone: 'cool', stage: 'live' }],
      [second.id, { tone: null, stage: 'live' }],
    ])

    const labels = await oql.queryMany('labels { tone stage } [id IN (:firstId, :secondId)] <id>', {
      firstId: first.id,
      secondId: second.id,
    })

    assert.deepStrictEqual(labels, [
      { tone: 'cool', stage: 'live' },
      { tone: null, stage: 'live' },
    ])
  })
})

describe('mutations on mixed-case tables and columns', () => {
  let oql: OQL

  before(async () => {
    oql = await createOQL(mixedCaseSchema)
  })

  after(() => {
    oql.close?.()
  })

  it('insert writes every column and returns the primary key', async () => {
    const person = await oql
      .entity('people')
      .insert({ displayName: 'Inserted', startTime: '07:15:00', currentPriority: 'high' })

    assert.strictEqual(typeof person.personId, 'number')

    const fetched = await oql.queryOne('people { displayName startTime currentPriority } [personId = :personId]', {
      personId: person.personId,
    })

    assert.strictEqual(fetched.displayName, 'Inserted')
    assert.strictEqual(String(fetched.startTime).slice(0, 5), '07:15')
    assert.strictEqual(fetched.currentPriority, 'high')
  })

  it('update writes the given columns', async () => {
    const person = await oql.entity('people').insert({ displayName: 'Before' })

    await oql.entity('people').update(person.personId, { displayName: 'After', currentPriority: 'low' })

    const fetched = await oql.queryOne('people { displayName currentPriority } [personId = :personId]', {
      personId: person.personId,
    })

    assert.deepStrictEqual(fetched, { displayName: 'After', currentPriority: 'low' })
  })

  it('bulkUpdate writes text, time and enum columns', async () => {
    const first = await oql.entity('people').insert({ displayName: 'First' })
    const second = await oql.entity('people').insert({ displayName: 'Second' })

    await oql.entity('people').bulkUpdate([
      [first.personId, { displayName: 'First updated', startTime: '09:00:00', currentPriority: 'critical' }],
      [second.personId, { displayName: 'Second updated', startTime: null, currentPriority: 'medium' }],
    ])

    const people = await oql.queryMany(
      'people { displayName startTime currentPriority } [personId IN (:firstId, :secondId)] <personId>',
      { firstId: first.personId, secondId: second.personId },
    )

    assert.strictEqual(people.length, 2)
    assert.strictEqual(people[0].displayName, 'First updated')
    assert.strictEqual(String(people[0].startTime).slice(0, 5), '09:00')
    assert.strictEqual(people[0].currentPriority, 'critical')
    assert.deepStrictEqual(people[1], { displayName: 'Second updated', startTime: null, currentPriority: 'medium' })
  })

  it('delete and bulkDelete remove rows', async () => {
    const first = await oql.entity('people').insert({ displayName: 'Delete one' })
    const second = await oql.entity('people').insert({ displayName: 'Delete two' })
    const third = await oql.entity('people').insert({ displayName: 'Delete three' })

    await oql.entity('people').delete(first.personId)
    await oql.entity('people').bulkDelete([second.personId, third.personId])

    const remaining = await oql.count('people [personId IN (:firstId, :secondId, :thirdId)]', {
      firstId: first.personId,
      secondId: second.personId,
      thirdId: third.personId,
    })

    assert.strictEqual(remaining, 0)
  })

  it('link and unlink write and remove link rows', async () => {
    const person = await oql.entity('people').insert({ displayName: 'Linked' })

    await oql.entity('people').link(person.personId, 'groups', 1)
    await oql.entity('people').link(person.personId, 'groups', 2)

    const linked = await oql.queryOne('people { groups { groupName } <groupId> } [personId = :personId]', {
      personId: person.personId,
    })

    assert.deepStrictEqual(linked.groups, [{ groupName: 'Drivers' }, { groupName: 'Dispatchers' }])

    await oql.entity('people').unlink(person.personId, 'groups', 1)

    const unlinked = await oql.queryOne('people { groups { groupName } } [personId = :personId]', {
      personId: person.personId,
    })

    assert.deepStrictEqual(unlinked.groups, [{ groupName: 'Dispatchers' }])
  })
})
