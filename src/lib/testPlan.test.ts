import { describe, expect, it } from 'vitest'
import type { Experiment, Stage } from './domain'
import type { RoutineItem } from './routine'
import { REFERENCE_KEY, buildTestPlan, nicknames, shortName, testGrid, testHint, testRoutine, testShortTitle, testTitle, varies } from './testPlan'

const product = (id: string, name: string, category: string | null, fins: { id: string; at: string }[] = []): Experiment =>
  ({
    id,
    product_mode: 'named',
    product_name: name,
    brand: null,
    photo_path: null,
    category,
    created_at: '2026-11-01T00:00:00Z',
    stages: fins.map(
      (f, i) =>
        ({ id: `${id}-s${i}`, experiment_id: id, finalization_id: f.id, stage_type: 'dry', captured_at: f.at, notes: null, is_favorite: false, created_at: '', photos: [{ id: 'p', angle: 'front' }] }) as unknown as Stage,
    ),
  }) as Experiment

const item = (finalization_id: string, experiment_id: string, step: RoutineItem['step'], position = 0): RoutineItem => ({ finalization_id, experiment_id, step, position, mask_kind: null })

const shampoo = product('sh', 'Shampoo Inc', 'shampoo')
const cond = product('co', 'Condicionador Inc', 'condicionador')
const leave = product('li', 'Leave-in Zacca', 'leave_in')
const widi = product('cw', 'Creme Widi', 'creme_pentear')
const lola = product('cl', 'Texturizador Lola', 'creme_pentear')
const geleia = product('gw', 'Geleia Widi', 'geleia', [{ id: 'f2', at: '2026-11-27T10:00:00Z' }])
const mousse = product('ms', 'Mousse Salon Line', 'mousse')
const cera = product('ce', 'Cera Zacca', 'cera')
const oleo = product('ol', 'Óleo', 'oleo')
const none = { ...product('none', '', null), product_mode: 'none' as const, product_name: null }
// A finalização sem nada depois do banho fica no Sem finalizador.
none.stages = product('x', '', null, [{ id: 'f3', at: '2026-11-25T10:00:00Z' }]).stages.map((s) => ({ ...s, experiment_id: 'none' }))
const creme1 = { ...widi, stages: product('cw', '', null, [{ id: 'f1', at: '2026-11-26T10:00:00Z' }]).stages }
const all = [shampoo, cond, leave, creme1, lola, geleia, mousse, cera, oleo, none]
const base = (f: string) => [item(f, 'sh', 'wash'), item(f, 'co', 'condition'), item(f, 'li', 'prep')]
const routines = {
  f1: [...base('f1'), item('f1', 'cw', 'shape')],
  f2: [...base('f2'), item('f2', 'cw', 'shape'), item('f2', 'gw', 'hold'), item('f2', 'ol', 'finish')],
  f3: base('f3'),
}

describe('testes para fazer', () => {
  const plan = buildTestPlan(all, routines)
  const byId = new Map(all.map((e) => [e.id, e]))
  const titles = plan.tests.map((t) => testTitle(t, byId))

  it('só variam os produtos de definir, fixar e os que modelam', () => {
    expect(varies(widi)).toBe(true)
    expect(varies(geleia)).toBe(true)
    expect(varies(cera)).toBe(true)
    expect(varies(oleo)).toBe(false)
    expect(varies(leave)).toBe(false)
    expect(varies(none)).toBe(false)
  })

  it('começa pela referência, depois um produto, depois as duplas permitidas', () => {
    expect(plan.tests[0].key).toBe(REFERENCE_KEY)
    expect(titles[0]).toBe('Sem finalizador')
    // os mais usados primeiro: Creme Widi antes do Texturizador
    expect(titles.slice(1, 6)).toEqual(['Creme Widi', 'Texturizador Lola', 'Geleia Widi', 'Mousse Salon Line', 'Cera Zacca'])
    expect(titles).toContain('Creme Widi + Geleia Widi')
    expect(titles).toContain('Texturizador Lola + Cera Zacca')
    // 1 referência + 5 sozinhos + 2x2 creme e fixar + 2 creme e cera
    expect(plan.tests).toHaveLength(12)
  })

  it('nunca junta dois da mesma etapa nem fixar com cera', () => {
    for (const t of plan.tests) {
      const steps = t.items.map((i) => i.step)
      expect(new Set(steps).size).toBe(steps.length)
      expect(steps.includes('hold') && steps.includes('finish')).toBe(false)
    }
  })

  it('marca como feito quando uma finalização tem exatamente aqueles produtos (o óleo não conta)', () => {
    const done = plan.tests.filter((t) => t.done).map((t) => testTitle(t, byId))
    expect(done).toEqual(['Sem finalizador', 'Creme Widi', 'Creme Widi + Geleia Widi'])
    expect(plan.doneCount).toBe(3)
    expect(plan.tests.find((t) => testTitle(t, byId) === 'Creme Widi + Geleia Widi')!.done!.id).toBe('f2')
    expect(testTitle(plan.next!, byId)).toBe('Texturizador Lola')
  })

  it('o que fica igual vem da última finalização: lavar, condicionar, preparar e o óleo', () => {
    expect(plan.base.map((i) => i.experimentId)).toEqual(['sh', 'co', 'li', 'ol'])
  })

  it('a rotina do teste junta o que fica igual com os produtos dele, na ordem', () => {
    const t = plan.tests.find((x) => testTitle(x, byId) === 'Texturizador Lola + Cera Zacca')!
    expect(testRoutine(plan, t.key)!.map((i) => `${i.step}:${i.experimentId}`)).toEqual(['wash:sh', 'condition:co', 'prep:li', 'shape:cl', 'finish:ol', 'finish:ce'])
    expect(testRoutine(plan, REFERENCE_KEY)!.map((i) => i.experimentId)).toEqual(['sh', 'co', 'li', 'ol'])
    expect(testRoutine(plan, 'nao-existe')).toBeNull()
  })

  it('explica a referência e os testes sem creme', () => {
    expect(testHint(plan.tests[0])).toMatch(/referência/)
    expect(testHint(plan.tests.find((t) => t.key === 'ms')!)).toMatch(/mais leve/)
    expect(testHint(plan.tests.find((t) => t.key === 'cw')!)).toBeNull()
    expect(testHint(plan.tests.find((t) => t.key === 'ce')!)).toMatch(/quase seco/)
  })

  it('em grade: uma linha sem creme e uma por creme, com os mesmos parceiros', () => {
    const grid = testGrid(plan)
    expect(grid.map((r) => r.shape)).toEqual([null, 'cw', 'cl'])
    expect(grid[0].tests.map((t) => t.key)).toEqual([REFERENCE_KEY, 'gw', 'ms', 'ce'])
    expect(grid[1].tests.map((t) => testTitle(t, byId))).toEqual(['Creme Widi', 'Creme Widi + Geleia Widi', 'Creme Widi + Mousse Salon Line', 'Creme Widi + Cera Zacca'])
    expect(grid.flatMap((r) => r.tests)).toHaveLength(plan.tests.length)
  })

  it('nomes curtos: começa no tipo e, nas linhas, sem o tipo', () => {
    expect(shortName('Modelando a Juba Geleia Seladora')).toBe('Geleia Seladora')
    expect(shortName('Cera Modeladora Efeito Brilho')).toBe('Cera Modeladora Efeito Brilho')
    expect(shortName('Creme de Pentear Modelador de Ondas', true)).toBe('Modelador de Ondas')
    expect(shortName('Creme para Pentear Definição Natural', true)).toBe('Definição Natural')
    expect(shortName('Ondulados Inc Gelatina', true)).toBe('Gelatina')
    expect(shortName('Geléia Mágica')).toBe('Geléia Mágica')
    expect(shortName('Super Geléia', true)).toBe('Geléia')
    expect(shortName('Gelado Forte')).toBe('Gelado Forte')
    expect(shortName('Texturizador Lola')).toBe('Texturizador Lola')
    expect(testShortTitle(plan.tests[0], byId)).toBe('Sem finalizador')
    expect(nicknames(['Modelando a Juba Geleia Seladora', 'Gelatina Modeladora Supervolume', 'Mousse Definidor Definição Natural', 'Cera Modeladora Efeito Brilho', 'Gel'])).toEqual([
      'Geleia Seladora',
      'Gelatina Modeladora',
      'Mousse Definidor',
      'Cera Modeladora',
      'Gel',
    ])
    expect(nicknames(['Gel de Cabelo Forte', 'Gel de Cabelo Leve'])).toEqual(['Gel de Cabelo Forte', 'Gel de Cabelo Leve'])
  })

  it('sem rotina nenhuma: nada feito e nada fixo', () => {
    const p = buildTestPlan([widi, geleia], {})
    expect(p.doneCount).toBe(0)
    expect(p.base).toEqual([])
    expect(p.tests.map((t) => t.key)).toEqual([REFERENCE_KEY, 'cw', 'gw', 'cw,gw'])
  })
})
