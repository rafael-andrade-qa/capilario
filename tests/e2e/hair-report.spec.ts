// Meu cabelo: trancada até 10 finalizações analisadas; depois, perguntas simples, a ficha da IA e o
// PDF para o barbeiro. A função hair-report é simulada (grava no banco local como a função faria).
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, test, type Page, type Route } from '@playwright/test'
import { adminClient, photoPath, testUser, type TestUser } from '../integration/helpers'
import { BACK, FRONT, LEFT, type TestFile } from './images'
import { SAMPLE_RESULT } from './hairReportSample'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('capilar:inicio:aba', 'dias'))
})
test.describe.configure({ mode: 'serial' })

const BUCKET = 'capilar-photos'
const admin = adminClient()
let me: TestUser
const exp = randomUUID()
let count = 0

/** Uma finalização com seco (frente e costas) e, se pedir, dia seguinte (3 ângulos), já analisada. */
async function analyzed(day: number, day2: number | null) {
  const fin = randomUUID()
  const moment = async (type: 'dry' | 'next_day', at: string, photos: [string, TestFile][]) => {
    const stageId = randomUUID()
    const list = []
    for (const [angle, file] of photos) {
      const id = randomUUID()
      const storage_path = photoPath(me.id, stageId, id, 'png')
      const up = await me.client.storage.from(BUCKET).upload(storage_path, file.buffer, { contentType: 'image/png' })
      if (up.error) throw up.error
      list.push({ id, angle, storage_path, mime_type: 'image/png', size_bytes: file.buffer.length })
    }
    const r = await me.client.rpc('finalize_stage', {
      p_experiment_id: exp,
      p_stage_id: stageId,
      p_photos: list,
      p_new_experiment: count++ === 0 ? { product_mode: 'named', product_name: 'Geleia Seladora', brand: 'Widi Care' } : null,
      p_new_stage: { stage_type: type, captured_at: at, notes: null, finalization_id: fin },
    })
    if (r.error) throw r.error
  }
  const dd = String(day).padStart(2, '0')
  await moment('dry', `2026-11-${dd}T15:00:00-03:00`, [['front', FRONT], ['back', BACK]])
  if (day2 != null) await moment('next_day', `2026-11-${String(day + 1).padStart(2, '0')}T09:00:00-03:00`, [['front', FRONT], ['left', LEFT], ['back', BACK]])
  const a = await admin.from('finalization_analyses').insert({
    finalization_id: fin,
    user_id: me.id,
    model: 'teste',
    result: { product: 'Geleia', hair_type: 'Ondulado 2C', tendency: '', traits: [], scores: { definition: 7, frizz_control: 6, volume: 7, day2 }, summary: 'Ok.', notes: { wet: '', dry: '', next_day: '' } },
  })
  if (a.error) throw a.error
}

test.beforeAll(async () => {
  me = await testUser('meu-cabelo-e2e')
  // 9 analisadas: a melhor de dia 2 (9) é a do dia 12.
  for (const [day, d2] of [[2, 6], [4, null], [6, 7], [8, 8], [10, null], [12, 9], [14, 7], [16, null], [18, 8]] as [number, number | null][]) await analyzed(day, d2)
})

async function login(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }))
  await page.goto('./')
  await page.getByLabel('E-mail').fill(me.email)
  await page.getByLabel('Senha', { exact: true }).fill(me.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('link', { name: '+ Nova finalização' })).toBeVisible()
}

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

function mockReport(page: Page) {
  const calls: { answers: Record<string, unknown>; images: { photo_id: string; label: string; data: string }[] }[] = []
  void page.route('**/functions/v1/hair-report', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
    const body = route.request().postDataJSON()
    calls.push(body)
    const { data, error } = await admin
      .from('hair_reports')
      .insert({
        user_id: me.id,
        model: 'claude-sonnet-5-5',
        analyzed: 10,
        answers: body.answers,
        result: SAMPLE_RESULT,
        photos: body.images.map((i: { photo_id: string; label: string }) => ({ photo_id: i.photo_id, label: i.label })),
      })
      .select()
      .single()
    if (error) throw error
    await json(route, 200, { report: data })
  })
  return calls
}

function pdfText(bytes: Buffer): string {
  const raw = bytes.toString('latin1')
  let out = ''
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length
    try {
      out += inflateSync(bytes.subarray(start, raw.indexOf('endstream', start))).toString('latin1')
    } catch {
      /* imagem */
    }
  }
  return out
}

test('trancada com 9: mostra quanto falta e o que vem na ficha', async ({ page }) => {
  await login(page)
  const card = page.getByRole('link', { name: /Meu cabelo/ })
  await expect(card).toContainText('9 de 10 finalizações analisadas para liberar a análise geral')
  await card.click()
  await expect(page.getByRole('heading', { name: 'Análise geral do cabelo' })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Finalizações analisadas' })).toHaveAttribute('aria-valuenow', '9')
  await expect(page.getByText('Falta 1 finalização analisada.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gerar minha análise geral' })).toHaveCount(0)
})

// As fotos de teste são sintéticas, sem rosto: a medição não acha ninguém e segue sem medidas.
const FACE_EXPECTED = null

test('com 10: perguntas simples, ficha da IA e PDF para o barbeiro', async ({ page }) => {
  await analyzed(20, null)
  const calls = mockReport(page)
  await login(page)
  await expect(page.getByRole('link', { name: /Meu cabelo/ })).toContainText('Análise geral liberada')
  await page.getByRole('link', { name: /Meu cabelo/ }).click()
  await expect(page.getByRole('heading', { name: 'Sua análise geral está liberada' })).toBeVisible()

  // Objetivo primeiro: opções e as palavras da pessoa.
  await page.getByRole('button', { name: 'Lavar, finalizar e esquecer o dia todo' }).click()
  await page.getByRole('button', { name: 'Assumir o cabelo natural, sem alisar' }).click()
  await page.getByLabel('Conta com as suas palavras').fill('Tomo banho, passo os produtos e ele seca pronto.')
  // Química: o "Qual?" e o "Quando?" só aparecem para quem fez.
  await expect(page.getByRole('radiogroup', { name: 'Qual?' })).toHaveCount(0)
  await page.getByRole('radio', { name: 'Já fiz e ainda tenho cabelo com química' }).click()
  await page.getByRole('group', { name: 'Qual?' }).getByRole('button', { name: 'Selagem' }).click()
  await page.getByRole('radio', { name: '6 meses a 1 ano' }).click()
  await page.getByRole('radio', { name: 'Usava quase todo dia, parei' }).click()
  await page.getByLabel('Como é o seu corte hoje?').fill('Laterais curtas, comprido em cima, para trás')
  await page.getByRole('radio', { name: 'Manter mais ou menos assim' }).click()
  await page.getByRole('button', { name: 'Ondas e cachos mais marcados' }).click()
  await page.getByRole('button', { name: 'Usar para a frente ou com franja' }).click()
  await expect(page.getByRole('button', { name: 'Ondas e cachos mais marcados' })).toHaveAttribute('aria-pressed', 'true')
  // Rosto: só com o ok da pessoa, medido no aparelho.
  await expect(page.getByRole('radiogroup', { name: 'Quer incluir o formato do rosto?' })).toBeVisible()
  await page.getByRole('radio', { name: 'Sim, pode medir' }).click()
  await page.getByRole('button', { name: 'Gerar minha análise geral' }).click()

  await expect(page.getByRole('heading', { name: 'Ondulado 2C' })).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0].answers).toEqual({
    goals: ['practical', 'natural'],
    goal_text: 'Tomo banho, passo os produtos e ele seca pronto.',
    chemical: 'has',
    chemical_kinds: ['selagem'],
    chemical_when: '6to12',
    heat: 'stopped',
    cut_now: 'Laterais curtas, comprido em cima, para trás',
    length: 'same',
    wants: ['waves', 'fringe'],
    note: '',
    face: FACE_EXPECTED,
  })
  // Fotos: os 3 ângulos do melhor dia 2 recente (dia 12) e frente e costas do seco da última (dia 20).
  expect(calls[0].images.map((i) => i.label)).toEqual([
    'Dia seguinte · Frente · 13/11',
    'Dia seguinte · Esquerdo · 13/11',
    'Dia seguinte · Costas · 13/11',
    'Seco · Frente · 20/11',
    'Seco · Costas · 20/11',
  ])
  expect(calls[0].images.every((i) => i.data.length > 100)).toBe(true)

  // A ficha
  await expect(page.getByText('tende a 3A no dia 2')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Seu objetivo' })).toContainText('Quero um cabelo prático')
  const face = page.getByRole('region', { name: 'Formato do rosto' })
  await expect(face).toContainText('tende a retangular')
  await expect(face).toContainText('entradas nas têmporas')
  const zones = page.getByRole('region', { name: 'Por região' })
  await expect(zones.getByText('Nuca', { exact: true })).toBeVisible()
  await expect(zones).toContainText('Mais aberto e solto')
  await expect(page.getByRole('region', { name: 'Histórico' })).toContainText('Já fiz e ainda tenho cabelo com química (Selagem); última há 6 meses a 1 ano')
  await expect(page.getByRole('region', { name: 'Para o barbeiro' })).toContainText('Corte a seco')
  await expect(page.getByRole('link', { name: 'Ver fotos de Shag ondulado' })).toHaveAttribute('href', 'https://www.google.com/search?tbm=isch&q=shag%20ondulado')
  await expect(page.getByRole('group', { name: 'Fotos usadas' }).getByRole('figure')).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'Próxima versão' })).toContainText('A próxima versão libera com mais 5 finalizações analisadas')

  // PDF
  await page.getByRole('button', { name: 'Enviar pro barbeiro (PDF)' }).click()
  const dialog = page.getByRole('dialog', { name: 'Enviar pro barbeiro' })
  const send = dialog.getByRole('button', { name: 'Enviar', exact: true })
  await expect(send).toBeEnabled({ timeout: 20_000 })
  const wait = page.waitForEvent('download')
  await send.click()
  const dl = await wait
  expect(dl.suggestedFilename()).toBe('Meu cabelo - ficha para o corte.pdf')
  const text = pdfText(readFileSync((await dl.path())!))
  for (const t of ['FICHA DO CABELO', 'Ondulado 2C', 'OBJETIVO', 'Quero um cabelo pr', 'Para o corte: Ondas e cachos', 'FORMATO DO ROSTO', 'Rosto oval', 'POR REGI', 'NUCA', 'HIST', 'VALE CONSIDERAR NO CORTE', 'Shag ondulado', 'Selagem', 'Leitura feita por IA']) expect(text).toContain(t)

  // De volta ao início: o atalho mostra o tipo.
  await page.goto('./#/')
  await expect(page.getByRole('link', { name: /Meu cabelo/ })).toContainText('Ondulado 2C · tende a 3A no dia 2')
})
