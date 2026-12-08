// Meu cabelo: a análise geral só grava quando está liberada (10 finalizações analisadas; depois,
// +5 desde a última versão), e cada conta só vê as próprias versões.
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { adminClient, anonClient, photoPath, testUser, tinyJpeg, type TestUser } from './helpers'

const BUCKET = 'capilar-photos'
const admin = adminClient()

async function analyzedFinalization(user: TestUser): Promise<void> {
  const stageId = randomUUID()
  const id = randomUUID()
  const fin = randomUUID()
  const storage_path = photoPath(user.id, stageId, id)
  const up = await user.client.storage.from(BUCKET).upload(storage_path, tinyJpeg(), { contentType: 'image/jpeg' })
  if (up.error) throw up.error
  const r = await user.client.rpc('finalize_stage', {
    p_experiment_id: randomUUID(),
    p_stage_id: stageId,
    p_photos: [{ id, angle: 'front', storage_path, mime_type: 'image/jpeg', size_bytes: 160 }],
    p_new_experiment: { product_mode: 'named', product_name: 'Geleia', brand: 'Marca' },
    p_new_stage: { stage_type: 'dry', captured_at: '2026-12-01T14:53:00-03:00', notes: null, finalization_id: fin },
  })
  if (r.error) throw r.error
  const a = await admin.from('finalization_analyses').insert({ finalization_id: fin, user_id: user.id, model: 'teste', result: { hair_type: 'Ondulado 2C' } })
  if (a.error) throw a.error
}

const report = { model: 'teste', analyzed: 10, answers: { chemical: 'never' }, result: { hair_type: 'Ondulado 2C' }, photos: [] }

describe('análise geral (hair_reports)', () => {
  let me: TestUser
  let other: TestUser
  beforeAll(async () => {
    me = await testUser('meu-cabelo')
    other = await testUser('meu-cabelo-outro')
    for (let i = 0; i < 9; i++) await analyzedFinalization(me)
  }, 60_000)

  it('com 9 analisadas ainda não libera e o banco recusa gravar', async () => {
    const s = await me.client.rpc('hair_report_status')
    expect(s.data).toMatchObject({ analyzed: 9, since_last: 9, last_at: null, min: 10, every: 5, ready: false })
    expect((await me.client.from('hair_reports').insert(report)).error).not.toBeNull()
  })

  it('com 10 libera; depois de gravar, a próxima versão pede +5', async () => {
    await analyzedFinalization(me)
    expect((await me.client.rpc('hair_report_status')).data).toMatchObject({ analyzed: 10, ready: true })
    const first = await me.client.from('hair_reports').insert(report).select().single()
    expect(first.error).toBeNull()
    expect(first.data.user_id).toBe(me.id)
    const s = (await me.client.rpc('hair_report_status')).data
    expect(s).toMatchObject({ analyzed: 10, since_last: 0, ready: false })
    expect(s.last_at).not.toBeNull()
    expect((await me.client.from('hair_reports').insert(report)).error).not.toBeNull()

    for (let i = 0; i < 5; i++) await analyzedFinalization(me)
    expect((await me.client.rpc('hair_report_status')).data).toMatchObject({ analyzed: 15, since_last: 5, ready: true })
    expect((await me.client.from('hair_reports').insert({ ...report, analyzed: 15 })).error).toBeNull()
    expect((await me.client.from('hair_reports').select('id')).data).toHaveLength(2)
  }, 60_000)

  it('ninguém vê nem mexe na análise dos outros', async () => {
    expect((await other.client.from('hair_reports').select('id')).data).toEqual([])
    expect((await other.client.rpc('hair_report_status')).data).toMatchObject({ analyzed: 0, ready: false })
    const del = await other.client.from('hair_reports').delete().eq('user_id', me.id).select()
    expect(del.data).toEqual([])
    expect((await anonClient().rpc('hair_report_status')).error).not.toBeNull()
    // Versão não se edita: só se gera outra.
    const upd = await me.client.from('hair_reports').update({ analyzed: 99 }).eq('user_id', me.id).select()
    expect(upd.error ?? upd.data?.length === 0).toBeTruthy()
  })
})
