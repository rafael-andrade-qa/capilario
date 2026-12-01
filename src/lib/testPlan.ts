// Testes para fazer: as combinações dos produtos que a pessoa tem, para descobrir o que funciona.
// Só muda o que dá forma ao cabelo (definir, fixar e o que modela no fim: pomada, cera, pasta);
// lavar, condicionar e preparar ficam iguais (os da última finalização). Regras:
// - um produto por etapa (dois cremes juntos pesam, e não dá para saber qual funcionou);
// - nada de gel/mousse (fixar) junto com cera/pomada/pasta (fica duro);
// - o primeiro é a referência: sem nada depois do banho.
// Um teste fica feito sozinho quando há uma finalização com exatamente aqueles produtos.
import { productLabel, type Experiment, type Finalization } from './domain'
import { ROUTINE_STEPS, allFinalizations, draftOf, lastRoutine, stepOfCategory, type DraftItem, type RoutineStep, type Routines } from './routine'

/** Do finalizar, só entram nos testes os que modelam; óleo, sérum e spray são acabamento. */
export const MODELING = new Set(['pomada', 'cera', 'pasta'])
/** Etapas que ficam iguais em todos os testes. */
const BASE_STEPS = new Set<RoutineStep>(['wash', 'condition', 'prep'])
/** Com quantos testes a lista vale a pena (a referência e pelo menos dois produtos). */
export const MIN_TESTS = 3
/** Chave do teste sem nada (a referência). */
export const REFERENCE_KEY = 'nada'

/** O produto entra nos testes (é de definir, de fixar ou modela no fim)? */
export function varies(e: Pick<Experiment, 'product_mode' | 'category'>): boolean {
  if (e.product_mode !== 'named') return false
  const step = stepOfCategory(e.category)
  if (step === 'finish') return !!e.category && MODELING.has(e.category)
  return step === 'shape' || step === 'hold'
}

export interface PlanTest {
  /** Os ids dos produtos, em ordem, separados por vírgula; "nada" na referência. */
  key: string
  items: { experimentId: string; step: RoutineStep }[]
  /** A finalização mais recente com exatamente estes produtos (null: ainda não feito). */
  done: Finalization | null
}

export interface TestPlan {
  /** O que fica igual em todos (lavar, condicionar, preparar e acabamentos da última finalização). */
  base: DraftItem[]
  tests: PlanTest[]
  doneCount: number
  next: PlanTest | null
}

const stepIndex = (s: RoutineStep) => ROUTINE_STEPS.findIndex((x) => x.id === s)

/** Chave de um conjunto de produtos (a ordem não importa). */
const keyOf = (ids: string[]) => (ids.length ? [...ids].sort().join(',') : REFERENCE_KEY)

export function buildTestPlan(experiments: Experiment[], routines: Routines): TestPlan {
  const byId = new Map(experiments.map((e) => [e.id, e]))
  const finals = allFinalizations(experiments)

  // Quantas vezes cada produto entrou numa rotina: os mais usados aparecem primeiro.
  const uses = new Map<string, number>()
  for (const list of Object.values(routines)) for (const i of list) uses.set(i.experiment_id, (uses.get(i.experiment_id) ?? 0) + 1)
  const order = (a: Experiment, b: Experiment) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || productLabel(a).localeCompare(productLabel(b), 'pt-BR')
  const group = (step: RoutineStep) =>
    experiments
      .filter((e) => varies(e) && stepOfCategory(e.category) === step)
      .sort(order)
      .map((e) => ({ experimentId: e.id, step }))
  const shape = group('shape')
  const hold = group('hold')
  const finish = group('finish')

  const combos: PlanTest['items'][] = [[]]
  combos.push(...shape.map((s) => [s]), ...hold.map((h) => [h]), ...finish.map((f) => [f]))
  for (const s of shape) for (const h of hold) combos.push([s, h])
  for (const s of shape) for (const f of finish) combos.push([s, f])

  // Feitos: a finalização mais recente com os mesmos produtos que variam (o resto não importa).
  const doneBy = new Map<string, Finalization>()
  for (const { finalization } of finals) {
    const items = draftOf(routines[finalization.id], experiments)
    if (!items.length) continue
    const ids = items.filter((i) => {
      const e = byId.get(i.experimentId)
      return !!e && varies(e)
    })
    const key = keyOf(ids.map((i) => i.experimentId))
    if (!doneBy.has(key)) doneBy.set(key, finalization)
  }

  const tests = combos.map((items) => {
    const key = keyOf(items.map((i) => i.experimentId))
    return { key, items, done: doneBy.get(key) ?? null }
  })
  const last = lastRoutine(experiments, routines).items
  const base = last.filter((i) => {
    if (BASE_STEPS.has(i.step)) return true
    const e = byId.get(i.experimentId)
    return i.step === 'finish' && !!e && !varies(e)
  })
  const doneCount = tests.filter((t) => t.done).length
  return { base, tests, doneCount, next: tests.find((t) => !t.done) ?? null }
}

/** Nome do teste: "Sem finalizador" ou os produtos: "Creme X + Geleia Y". */
export function testTitle(t: Pick<PlanTest, 'items'>, byId: Map<string, Experiment>): string {
  if (!t.items.length) return 'Sem finalizador'
  return t.items.map((i) => (byId.get(i.experimentId) ? productLabel(byId.get(i.experimentId)!) : 'Produto')).join(' + ')
}

/** Uma linha que explica o teste (só nos que pedem). */
export function testHint(t: Pick<PlanTest, 'items'>): string | null {
  if (!t.items.length) return 'A referência: como o cabelo fica sem nada depois do banho. Todo o resto se compara com ele.'
  if (t.items.length === 1 && t.items[0].step === 'hold') return 'Sem creme: o mais leve possível.'
  if (t.items.length === 1 && t.items[0].step === 'finish') return 'Só ele, no fim, com o cabelo quase seco.'
  return null
}

/** A rotina para começar o teste: o que fica igual mais os produtos dele, na ordem das etapas. */
export function testRoutine(plan: TestPlan, key: string): DraftItem[] | null {
  const t = plan.tests.find((x) => x.key === key)
  if (!t) return null
  const items: DraftItem[] = [...plan.base, ...t.items.map((i) => ({ experimentId: i.experimentId, step: i.step, maskKind: null }))]
  return items.sort((a, b) => stepIndex(a.step) - stepIndex(b.step))
}

/** As regras, para a tela e o PDF. */
export const TEST_RULES: { title: string; text: string }[] = [
  { title: 'Um produto por etapa', text: 'Dois cremes ou duas geleias no mesmo dia pesam, e não dá para saber qual funcionou.' },
  { title: 'Gel ou mousse não vai com cera', text: 'Fixação demais: o cabelo fica duro. Pomada, cera e pasta entram em dia sem gel.' },
  { title: 'Óleo, sérum e spray ficam de fora', text: 'São acabamento: use em qualquer teste, se quiser.' },
]
