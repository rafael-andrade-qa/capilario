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

// Palavras de tipo que aparecem nos nomes dos produtos (as mais longas primeiro).
const TYPE_WORDS = [
  'creme de pentear',
  'creme para pentear',
  'ativador de cachos',
  'pasta modeladora',
  'gelatina',
  'geleia',
  'mousse',
  'pomada',
  'manteiga',
  'finalizador',
  'creme',
  'ativador',
  'cera',
  'pasta',
  'gel',
]
/** Minúsculas e sem acento, com o mesmo tamanho (para achar a posição no nome original). */
const fold = (s: string) => s.split('').map((c) => c.normalize('NFD')[0].toLowerCase()).join('')
const typeAt = (folded: string, at: number) => TYPE_WORDS.find((w) => folded.startsWith(w, at) && (folded.length === at + w.length || folded[at + w.length] === ' '))

/**
 * Nome curto, para a grade de testes: começa no tipo do produto, sem a linha antes dele
 * ("Modelando a Juba Geleia Seladora" vira "Geleia Seladora"). Com `dropType`, tira também o tipo
 * do começo ("Creme de Pentear Modelador de Ondas" vira "Modelador de Ondas").
 */
export function shortName(name: string, dropType = false): string {
  let s = name.trim().replace(/\s+/g, ' ')
  const f = fold(s)
  for (let i = 1; i < f.length; i++) {
    if (f[i - 1] === ' ' && typeAt(f, i)) {
      s = s.slice(i)
      break
    }
  }
  if (dropType) {
    const w = typeAt(fold(s), 0)
    const rest = w ? s.slice(w.length).trim() : ''
    if (rest.length >= 3) s = rest
  }
  return s ? s[0].toUpperCase() + s.slice(1) : name
}

const LINKS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'para', 'com'])

/**
 * Apelidos para a grade: o nome curto com só as duas primeiras palavras ("Mousse Definidor"), ou
 * mais, até não ficar nenhum igual a outro da lista.
 */
export function nicknames(names: string[]): string[] {
  const words = names.map((n) => shortName(n).split(' '))
  const cut = (w: string[], k: number) => {
    let seen = 0
    let i = 0
    while (i < w.length && seen < k) if (!LINKS.has(fold(w[i++]))) seen++
    return w.slice(0, i).join(' ')
  }
  const k = words.map(() => 2)
  for (let round = 0; round < 12; round++) {
    const out = words.map((w, i) => cut(w, k[i]))
    const dup = out.map((o, i) => out.indexOf(o) !== i || out.lastIndexOf(o) !== i)
    if (!dup.some(Boolean)) return out
    dup.forEach((d, i) => d && k[i]++)
  }
  return words.map((w) => w.join(' '))
}

/** Nome do teste com os nomes curtos: "Creme de Pentear Modelador de Ondas + Geleia Seladora". */
export function testShortTitle(t: Pick<PlanTest, 'items'>, byId: Map<string, Experiment>): string {
  if (!t.items.length) return 'Sem finalizador'
  return t.items.map((i) => (byId.get(i.experimentId) ? shortName(productLabel(byId.get(i.experimentId)!)) : 'Produto')).join(' + ')
}

export interface TestGridRow {
  /** O produto de definir da linha (null: a linha sem creme). */
  shape: string | null
  /** Os testes da linha: primeiro o sozinho (ou a referência), depois com cada fixador ou cera. */
  tests: PlanTest[]
}

/** Os testes em grade: uma linha para cada creme (e uma sem creme), na ordem do plano. */
export function testGrid(plan: Pick<TestPlan, 'tests'>): TestGridRow[] {
  const rows = new Map<string | null, PlanTest[]>()
  for (const t of plan.tests) {
    const shape = t.items.find((i) => i.step === 'shape')?.experimentId ?? null
    rows.set(shape, [...(rows.get(shape) ?? []), t])
  }
  return [...rows].map(([shape, tests]) => ({ shape, tests }))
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
