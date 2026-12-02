// "O que você usou?": a rotina da finalização, por etapa. Nova finalização: começa igual à
// última, e a pessoa toca só no que mudou; depois segue para as fotos, no produto principal (o
// finalizador; sem ele, Sem finalizador). Finalização que já existe: edita a rotina dela.
// Produto que ainda não está cadastrado: o catálogo abre aqui mesmo, sem sair da rotina.
import { useMemo, useState } from 'react'
import { CloseIcon } from '../components/ActionIcons'
import { PageHeader } from '../components/PageHeader'
import { PageSkeleton } from '../components/Skeleton'
import { ProductThumb, productThumbPath } from '../components/ProductThumb'
import { useSheet } from '../components/FinalizationStrip'
import { useToast } from '../components/Toasts'
import { saveRoutine } from '../lib/api'
import { NO_FINISHER_ID, brandLabel, findFinalization, finalizationWhen, productLabel, type Experiment } from '../lib/domain'
import {
  MASK_KINDS,
  ROUTINE_STEPS,
  maskKindLabel,
  changeSummary,
  diffRoutine,
  draftOf,
  itemName,
  lastRoutine,
  principalOf,
  stepOfCategory,
  type DraftItem,
  type MaskKind,
  type RoutineStep,
} from '../lib/routine'
import { href, navigate, previousPath } from '../lib/router'
import { useHistory, useThumbUrls } from '../lib/state'
import { uuid } from '../lib/uuid'
import { ProductNewFlow } from './ProductEdit'
import { buildTestPlan, testRoutine, testTitle } from '../lib/testPlan'

/** Rotina de uma finalização nova, gravada depois que o primeiro momento é salvo. */
export const PENDING_KEY = 'capilar:rotina:pendente'

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
function writeJson(key: string, v: unknown) {
  try {
    if (v === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(v))
  } catch {
    // sem armazenamento: o rascunho se perde, a rotina continua funcionando
  }
}

/** Rotina pendente de uma finalização nova (lida pelo formulário de fotos). */
export function takePendingRoutine(finalizationId: string): DraftItem[] | null {
  const p = readJson<{ finalizationId: string; items: DraftItem[] }>(PENDING_KEY)
  if (!p || p.finalizationId !== finalizationId) return null
  writeJson(PENDING_KEY, null)
  return p.items
}

export function RoutineEditRoute({ finalizationId, params }: { finalizationId: string | null; params: URLSearchParams }) {
  const { experiments, routines } = useHistory()
  if (experiments === null) return <PageSkeleton />
  if (finalizationId) {
    const hit = findFinalization(experiments, finalizationId)
    if (!hit) {
      return (
        <main className="page">
          <PageHeader title="Rotina" back={{ label: 'Voltar ao histórico', href: href('/') }} />
          <p className="muted">Finalização não encontrada.</p>
        </main>
      )
    }
    return (
      <RoutineEdit
        key={finalizationId}
        experiments={experiments}
        base={draftOf(routines[finalizationId], experiments)}
        baseLabel={null}
        edit={{ finalizationId, principal: hit.experiment, when: finalizationWhen(hit.finalization) }}
      />
    )
  }
  const last = lastRoutine(experiments, routines)
  // "+" de um produto: a finalização fica nele (ele entra na etapa dele, no lugar do que estava lá).
  const fixed = experiments.find((e) => e.id === params.get('com') && e.product_mode === 'named') ?? null
  // Um teste da lista "Testes para fazer": a rotina já vem pronta.
  const testKey = params.get('teste')
  const plan = testKey ? buildTestPlan(experiments, routines) : null
  const testItems = plan && testKey ? testRoutine(plan, testKey) : null
  const test = plan && testItems ? { items: testItems, title: testTitle(plan.tests.find((t) => t.key === testKey)!, new Map(experiments.map((e) => [e.id, e]))) } : null
  return (
    <RoutineEdit
      key={`nova-${fixed?.id ?? ''}-${testKey ?? ''}`}
      experiments={experiments}
      base={last.items}
      baseLabel={last.from ? finalizationWhen(last.from) : null}
      edit={null}
      fixed={fixed}
      test={test}
    />
  )
}

/** Para onde a seta volta: a tela anterior (menos a rotina e as fotos da finalização); sem ela, o início. */
function backFrom(prev: string | null): { label: string; href: string } {
  if (!prev || prev.startsWith('/rotina') || /\/(nova-finalizacao|nova-etapa)/.test(prev)) return { label: 'Voltar ao histórico', href: href('/') }
  if (prev === '/' || prev.startsWith('/?')) return { label: 'Voltar ao histórico', href: href(prev) }
  if (prev.startsWith('/testes')) return { label: 'Voltar aos testes', href: href(prev) }
  return { label: 'Voltar', href: href(prev) }
}

function RoutineEdit({
  experiments,
  base,
  baseLabel,
  edit,
  fixed = null,
  test = null,
}: {
  experiments: Experiment[]
  /** Rotina de partida (a última, ou a desta finalização). */
  base: DraftItem[]
  /** "20/11": de quando é a rotina de partida (nova finalização). */
  baseLabel: string | null
  edit: { finalizationId: string; principal: Experiment; when: string } | null
  /** Nova finalização já com o produto principal escolhido (o "+" do produto). */
  fixed?: Experiment | null
  /** Nova finalização de um teste: a rotina dele, pronta. */
  test?: { items: DraftItem[]; title: string } | null
}) {
  const { reload, routines } = useHistory()
  const notify = useToast()
  // A seta volta para a tela de onde a pessoa veio (os testes, o produto, a finalização…).
  const [back] = useState(() => backFrom(previousPath()))
  const products = useMemo(() => experiments.filter((e) => e.product_mode === 'named'), [experiments])
  const byId = useMemo(() => new Map(experiments.map((e) => [e.id, e])), [experiments])

  const [items, setItems] = useState<DraftItem[]>(() => {
    if (test) return test.items
    if (fixed && !base.some((i) => i.experimentId === fixed.id)) {
      const step = stepOfCategory(fixed.category)
      return [...base.filter((i) => i.step !== step), { experimentId: fixed.id, step, maskKind: null }]
    }
    return base
  })
  const [picking, setPicking] = useState<{ step: RoutineStep; current: DraftItem | null } | null>(null)
  // Cadastrando um produto novo para esta etapa (o catálogo abre no lugar da rotina).
  const [adding, setAdding] = useState<{ step: RoutineStep; current: DraftItem | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Onde a finalização nova fica (o finalizador; sem ele, Sem finalizador). Ao editar, o banco decide.
  const principalId = principalOf(items)
  const diff = useMemo(() => diffRoutine(base, items, experiments), [base, items, experiments])
  const changedSteps = new Set(diff.changed.map((c) => c.step))
  const baseIds = new Set(base.map((i) => `${i.step}|${i.experimentId}|${i.maskKind ?? ''}`))

  const thumbPaths = useMemo(() => products.map((p) => productThumbPath(p)).filter((p): p is string => !!p), [products])
  const { urls } = useThumbUrls(thumbPaths)

  function choose(step: RoutineStep, current: DraftItem | null, experimentId: string | null) {
    setItems((prev) => {
      let next = prev.filter((i) => i !== current)
      if (experimentId) {
        next = next.filter((i) => i.experimentId !== experimentId)
        const keepKind = current?.step === 'mask' ? current.maskKind : lastKind(experimentId)
        const item: DraftItem = { experimentId, step, maskKind: step === 'mask' ? keepKind : null }
        const at = current ? prev.indexOf(current) : -1
        if (at >= 0) next.splice(Math.min(at, next.length), 0, item)
        else next.push(item)
      }
      return next
    })
    setPicking(null)
  }

  /** Tipo da máscara usado da última vez com este produto. */
  function lastKind(experimentId: string): MaskKind | null {
    for (const list of Object.values(routines)) {
      const hit = list.find((i) => i.experiment_id === experimentId && i.mask_kind)
      if (hit) return hit.mask_kind
    }
    return null
  }

  function setKind(item: DraftItem, kind: MaskKind) {
    setItems((prev) => prev.map((i) => (i === item ? { ...i, maskKind: kind } : i)))
  }

  function newProduct(step: RoutineStep, current: DraftItem | null) {
    setPicking(null)
    setAdding({ step, current })
    window.scrollTo(0, 0)
  }

  async function submit() {
    setError(null)
    if (edit) {
      setBusy(true)
      try {
        await saveRoutine(edit.finalizationId, items)
        await reload()
        notify('Rotina salva.')
        navigate('/')
      } catch (e) {
        setError((e as Error).message)
        setBusy(false)
      }
      return
    }
    // Nova: a rotina é gravada junto com o primeiro momento (fica pendente até lá).
    const finalizationId = uuid()
    writeJson(PENDING_KEY, { finalizationId, items })
    navigate(`/produto/${principalId ?? NO_FINISHER_ID}/nova-finalizacao?finalizacao=${finalizationId}`)
  }

  if (adding) {
    return (
      <ProductNewFlow
        onCancel={() => setAdding(null)}
        onCreated={(id) => {
          choose(adding.step, adding.current, id)
          setAdding(null)
          window.scrollTo(0, 0)
        }}
      />
    )
  }

  return (
    <main className="page routine-page">
      <PageHeader title={edit ? `Rotina de ${['Hoje', 'Ontem'].includes(edit.when) ? edit.when.toLowerCase() : edit.when}` : 'O que você usou?'} back={back} />

      {test && (
        <p className="routine-banner">
          Teste <strong>{test.title}</strong>: a rotina já vem pronta. Confira e siga para as fotos.
        </p>
      )}
      {!edit && !test && baseLabel && items.length > 0 && (
        <p className="routine-banner">
          Igual à de <strong>{baseLabel === 'Hoje' || baseLabel === 'Ontem' ? baseLabel.toLowerCase() : baseLabel}</strong>. Toque só no que mudou.
        </p>
      )}
      {!edit && !baseLabel && <p className="muted small routine-intro">Toque nas etapas que você fez. As outras podem ficar vazias.</p>}

      <section className="card routine-steps" aria-label="Rotina">
        {ROUTINE_STEPS.map((s) => {
          const list = items.filter((i) => i.step === s.id)
          return (
            <div key={s.id} className="routine-step" role="group" aria-label={s.label}>
              <div className="routine-head">
                <span className="routine-label">{s.short}</span>
                {list.length > 0 && (
                  <button type="button" className="routine-more" onClick={() => setPicking({ step: s.id, current: null })} aria-label={`Adicionar em ${s.label}`}>
                    + outro
                  </button>
                )}
              </div>
              <div className="routine-items">
                {list.map((item) => {
                  const e = byId.get(item.experimentId)
                  const isNew = !!baseLabel && !baseIds.has(`${item.step}|${item.experimentId}|${item.maskKind ?? ''}`)
                  const kind = item.step === 'mask' ? maskKindLabel(item.maskKind) : null
                  return (
                    <div key={item.experimentId} className="routine-item-row">
                      <button
                        type="button"
                        className={`routine-item ${isNew ? 'changed' : ''}`}
                        onClick={() => setPicking({ step: s.id, current: item })}
                        aria-label={`${s.label}: ${itemName(e)}. Trocar`}
                        title={e ? [productLabel(e), brandLabel(e)].filter(Boolean).join(' · ') : undefined}
                      >
                        <span className="routine-item-name">{e ? productLabel(e) : 'Produto'}</span>
                        {item.step === 'mask' && <span className={`routine-tag ${kind ? '' : 'empty'}`}>{kind ?? 'tipo?'}</span>}
                      </button>
                      {(
                        <button type="button" className="routine-remove" onClick={() => choose(s.id, item, null)} aria-label={`Tirar ${itemName(e)} de ${s.label}`} title="Tirar da rotina">
                          <CloseIcon size={14} />
                        </button>
                      )}
                    </div>
                  )
                })}
                {list.length === 0 && (
                  <button type="button" className="routine-add" onClick={() => setPicking({ step: s.id, current: null })} aria-label={`Adicionar em ${s.label}`}>
                    + {s.add}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </section>

      {!edit && baseLabel && changedSteps.size > 0 && (
        <p className="muted small routine-summary" data-testid="routine-summary">
          {changeSummary(diff.changed)}
        </p>
      )}

      {error && <p className="alert alert-error">{error}</p>}
      <button type="button" className={`btn btn-primary btn-block routine-go ${busy ? 'is-busy' : ''}`} onClick={() => void submit()} disabled={busy}>
        {edit ? (busy ? 'Salvando…' : 'Salvar rotina') : 'Continuar para as fotos'}
      </button>
      {!edit && items.length > 0 && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setItems([])}>
          Começar do zero
        </button>
      )}

      {picking && (
        <PickSheet
          step={picking.step}
          current={picking.current}
          products={products}
          urls={urls}
          taken={new Set(items.filter((i) => i !== picking.current).map((i) => i.experimentId))}
          lastUsed={lastUsedMap(experiments, routines)}
          onPick={(id) => choose(picking.step, picking.current, id)}
          onKind={(k) => {
            if (picking.current) setKind(picking.current, k)
            setPicking(null)
          }}
          onNew={() => newProduct(picking.step, picking.current)}
          onClose={() => setPicking(null)}
        />
      )}
    </main>
  )
}

/** Quando cada produto foi usado pela última vez (em qualquer finalização). */
function lastUsedMap(experiments: Experiment[], routines: Record<string, { experiment_id: string }[]>): Map<string, string> {
  const out = new Map<string, string>()
  const starts = new Map<string, string>()
  for (const e of experiments)
    for (const s of e.stages) {
      const prev = starts.get(s.finalization_id)
      if (!prev || s.captured_at < prev) starts.set(s.finalization_id, s.captured_at)
    }
  for (const [fin, list] of Object.entries(routines)) {
    const at = starts.get(fin)
    if (!at) continue
    for (const i of list) if (!out.has(i.experiment_id) || out.get(i.experiment_id)! < at) out.set(i.experiment_id, at)
  }
  return out
}

function PickSheet({
  step,
  current,
  products,
  urls,
  taken,
  lastUsed,
  onPick,
  onKind,
  onNew,
  onClose,
}: {
  step: RoutineStep
  current: DraftItem | null
  products: Experiment[]
  urls: Record<string, string>
  taken: Set<string>
  lastUsed: Map<string, string>
  onPick: (experimentId: string | null) => void
  /** Máscara: o tipo do cronograma (hidratação, nutrição, reconstrução). */
  onKind: (kind: MaskKind) => void
  onNew: () => void
  onClose: () => void
}) {
  const sheet = useSheet(onClose)
  const info = ROUTINE_STEPS.find((s) => s.id === step)!
  const free = products.filter((p) => !taken.has(p.id))
  // Os usados primeiro (o mais recente no topo); depois os que nunca entraram numa rotina.
  const recentFirst = (a: Experiment, b: Experiment) => (lastUsed.get(b.id) ?? '').localeCompare(lastUsed.get(a.id) ?? '') || productLabel(a).localeCompare(productLabel(b))
  const mine = free.filter((p) => stepOfCategory(p.category) === step).sort(recentFirst)
  const others = free.filter((p) => stepOfCategory(p.category) !== step).sort(recentFirst)
  // Só os produtos desta etapa; os de outro tipo ficam escondidos atrás de um botão.
  const [showOthers, setShowOthers] = useState(false)
  const row = (p: Experiment) => {
    const used = lastUsed.get(p.id)
    const on = current?.experimentId === p.id
    return (
      <li key={p.id}>
        <button type="button" className={`pick-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick(p.id)}>
          <ProductThumb experiment={p} urls={urls} />
          <span className="pick-text">
            <strong>{productLabel(p)}</strong>
            <span className="muted small">
              {[brandLabel(p), used ? `última vez ${new Date(used).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : null].filter(Boolean).join(' · ')}
            </span>
          </span>
        </button>
      </li>
    )
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={sheet} className="sheet pick-sheet" role="dialog" aria-modal="true" aria-label={`${info.label}: qual produto?`} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <h2 className="sheet-title">{info.label}: qual produto?</h2>
        {step === 'mask' && current && (
          <div className="pick-kind">
            <p className="muted small">Tipo da máscara (cronograma capilar)</p>
            <div className="routine-kinds" role="radiogroup" aria-label="Tipo da máscara">
              {MASK_KINDS.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={current.maskKind === k.id} className={`chip-btn ${current.maskKind === k.id ? 'on' : ''}`} onClick={() => onKind(k.id)}>
                  {k.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {current && (
          <button type="button" className="btn btn-ghost btn-block danger-text pick-remove" onClick={() => onPick(null)}>
            Tirar desta etapa
          </button>
        )}
        {mine.length > 0 && <ul className="pick-list">{mine.map(row)}</ul>}
        {mine.length === 0 && (
          <p className="muted small pick-none">
            {products.some((p) => stepOfCategory(p.category) === step) ? 'Os seus produtos desta etapa já estão na rotina.' : 'Você ainda não tem produtos desta etapa.'}
          </p>
        )}
        {others.length > 0 &&
          (showOthers ? (
            <>
              <p className="muted small pick-others-title">Outros produtos seus (de outras etapas)</p>
              <ul className="pick-list">{others.map(row)}</ul>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setShowOthers(true)}>
              Usar um produto de outra etapa
            </button>
          ))}
        <button type="button" className="btn btn-outline-brand btn-block pick-new" onClick={onNew}>
          + Cadastrar produto
        </button>
      </div>
    </div>
  )
}
