// Testes para fazer (as combinações dos produtos, com a rotina pronta) e Mostrar meus produtos (PDF).
// Sem compartilhamento de arquivos (como num computador), o PDF é baixado: dá para ler o texto.
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { photoPath, testUser, type TestUser } from '../integration/helpers'
import { FRONT } from './images'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('capilar:inicio:aba', 'produtos'))
})
test.describe.configure({ mode: 'serial' })

let me: TestUser
const ids: Record<string, string> = {}

async function product(key: string, name: string, category: string) {
  ids[key] = randomUUID()
  const r = await me.client.rpc('create_product', { p_experiment_id: ids[key], p_name: name, p_brand: 'Marca T', p_category: category })
  if (r.error) throw r.error
}

test.beforeAll(async () => {
  me = await testUser('testes-e2e')
  await product('sh', 'Shampoo Teste', 'shampoo')
  await product('li', 'Leave-in Teste', 'leave_in')
  await product('ca', 'Creme Alfa', 'creme_pentear')
  await product('cb', 'Creme Beta', 'creme_pentear')
  await product('ge', 'Geleia Gama', 'geleia')
  await product('ce', 'Cera Delta', 'cera')
  // Uma finalização já feita: Creme Alfa + Geleia Gama (fica na geleia, o finalizador).
  const stageId = randomUUID()
  const finalizationId = randomUUID()
  const photoId = randomUUID()
  const storage_path = photoPath(me.id, stageId, photoId).replace(/\.jpg$/, '.png')
  const up = await me.client.storage.from('capilar-photos').upload(storage_path, FRONT.buffer, { contentType: 'image/png' })
  if (up.error) throw up.error
  const r = await me.client.rpc('finalize_stage', {
    p_experiment_id: ids.ge,
    p_stage_id: stageId,
    p_photos: [{ id: photoId, angle: 'front', storage_path, mime_type: 'image/png', size_bytes: FRONT.buffer.length }],
    p_new_experiment: null,
    p_new_stage: { stage_type: 'dry', captured_at: '2026-11-26T10:00:00-03:00', notes: null, finalization_id: finalizationId },
  })
  if (r.error) throw r.error
  const items = [
    { experiment_id: ids.sh, step: 'wash', mask_kind: null },
    { experiment_id: ids.li, step: 'prep', mask_kind: null },
    { experiment_id: ids.ca, step: 'shape', mask_kind: null },
    { experiment_id: ids.ge, step: 'hold', mask_kind: null },
  ]
  const s = await me.client.rpc('set_routine', { p_finalization_id: finalizationId, p_items: items })
  if (s.error) throw s.error
})

async function login(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }))
  await page.goto('./')
  await page.getByLabel('E-mail').fill(me.email)
  await page.getByLabel('Senha', { exact: true }).fill(me.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('link', { name: '+ Nova finalização' })).toBeVisible()
}

function pdfText(bytes: Buffer): string {
  const raw = bytes.toString('latin1')
  let out = ''
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length
    const end = raw.indexOf('endstream', start)
    try {
      out += inflateSync(bytes.subarray(start, end)).toString('latin1')
    } catch {
      /* imagem ou bloco sem compressão */
    }
  }
  return out
}

async function downloadPdf(page: Page, dialogName: string) {
  const dialog = page.getByRole('dialog', { name: dialogName })
  const send = dialog.getByRole('button', { name: 'Enviar', exact: true })
  await expect(send).toBeEnabled({ timeout: 20_000 })
  const wait = page.waitForEvent('download')
  await send.click()
  const dl = await wait
  const bytes = readFileSync((await dl.path())!)
  if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/${dl.suggestedFilename()}`, bytes)
  return { name: dl.suggestedFilename(), text: pdfText(bytes) }
}

test('testes para fazer: combinações, o feito marcado e a rotina pronta', async ({ page }) => {
  await login(page)
  // 1 sem nada + 4 sozinhos + 2 cremes com a geleia + 2 cremes com a cera
  const shortcut = page.getByRole('link', { name: /Testes para fazer/ })
  await expect(shortcut).toContainText('1 de 9 feitos · próximo: Sem finalizador')
  await shortcut.click()
  await expect(page.getByRole('heading', { name: 'Testes para fazer' })).toBeVisible()
  await expect(page.locator('.test-cell')).toHaveCount(9)
  // Em cima, o próximo: a referência, com o que fica de sempre.
  const card = page.locator('.test-card')
  await expect(card).toContainText('Próximo teste')
  await expect(card.getByRole('heading', { name: 'Sem finalizador' })).toBeVisible()
  await expect(card.locator('.tests-base')).toHaveText('E o de sempre: shampoo e leave-in.')
  // Uma linha sem creme e uma por creme.
  await expect(page.locator('.tests-grid-name')).toHaveText(['Sem creme · um produto só', 'Alfa', 'Beta'])
  // Na linha de cada creme, os que faltam primeiro e o feito no fim.
  await expect(page.locator('.tests-grid-row').nth(1).locator('.test-cell-label')).toHaveText(['Só ele', '+ Cera Delta', '+ Geleia Gama'])
  await expect(page.locator('.tests-grid-count')).toHaveText(['0 de 3', '1 de 3', '0 de 3'])
  const done = page.locator('.test-cell.done')
  await expect(done).toHaveCount(1)
  await expect(done).toHaveAccessibleName('Creme Alfa + Geleia Gama, feito')
  await done.click()
  await expect(card).toContainText('Feito')
  await expect(card.getByRole('link', { name: /Feito em 26\/11/ })).toBeVisible()
  // Nunca dois cremes juntos, nem geleia com cera.
  await expect(page.getByRole('button', { name: 'Creme Alfa + Creme Beta' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Geleia Gama + Cera Delta' })).toHaveCount(0)

  // PDF do plano
  await page.getByRole('button', { name: 'Enviar PDF do plano de testes' }).click()
  const plan = await downloadPdf(page, 'Enviar o plano de testes')
  expect(plan.name).toBe('Plano de testes do cabelo.pdf')
  expect(plan.text).toContain('Creme Beta + Geleia Gama')
  expect(plan.text).toContain('Sempre igual')
  expect(plan.text).toContain('Feito em 26/11')

  // Fazer um teste: a nova finalização abre com a rotina dele.
  await page.getByRole('button', { name: 'Creme Beta + Geleia Gama', exact: true }).click()
  await expect(card.getByRole('heading', { name: 'Creme Beta + Geleia Gama' })).toBeVisible()
  await page.getByRole('button', { name: 'Fazer o teste Creme Beta + Geleia Gama' }).click()
  await expect(page.getByRole('heading', { name: 'O que você usou?' })).toBeVisible()
  await expect(page.getByText('Teste Creme Beta + Geleia Gama: a rotina já vem pronta.')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Lavar' })).toContainText('Shampoo Teste')
  await expect(page.getByRole('group', { name: 'Preparar' })).toContainText('Leave-in Teste')
  await expect(page.getByRole('group', { name: 'Definir' })).toContainText('Creme Beta')
  await expect(page.getByRole('group', { name: 'Definir' })).not.toContainText('Creme Alfa')
  await expect(page.getByRole('group', { name: 'Fixar' })).toContainText('Geleia Gama')
  // A seta volta para os testes (de onde veio), não para o início.
  await page.getByRole('link', { name: 'Voltar aos testes' }).click()
  await expect(page.getByRole('heading', { name: 'Testes para fazer' })).toBeVisible()
})

test('mostrar meus produtos: escolher, recado e PDF por etapa', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: 'Mostrar meus produtos em PDF' }).click()
  await expect(page.getByRole('heading', { name: 'Mostrar meus produtos' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gerar PDF · 6 produtos' })).toBeVisible()
  await page.getByRole('checkbox', { name: /Cera Delta/ }).uncheck()
  await page.getByRole('switch', { name: /Como fica com cada um/ }).check()
  await page.getByLabel('Recado (opcional)').fill('Quero manter as ondas em cima.')
  await page.getByRole('button', { name: 'Gerar PDF · 5 produtos' }).click()
  const pdf = await downloadPdf(page, 'Enviar os meus produtos')
  expect(pdf.name).toBe('Meus produtos de cabelo.pdf')
  for (const t of ['Creme Alfa', 'Geleia Gama', 'Shampoo Teste', 'Quero manter as ondas em cima.', 'Rotina que mais uso', 'DEFINIR', 'em 1 finaliza']) expect(pdf.text).toContain(t)
  expect(pdf.text).not.toContain('Cera Delta')

  // Marcar todos volta os 6; desmarcar todos: o botão pede um produto.
  await page.getByRole('button', { name: 'Marcar todos' }).click()
  await expect(page.getByRole('button', { name: 'Gerar PDF · 6 produtos' })).toBeVisible()
  await page.getByRole('button', { name: 'Desmarcar todos' }).click()
  await expect(page.getByRole('button', { name: 'Escolha pelo menos um produto' })).toBeDisabled()
})
