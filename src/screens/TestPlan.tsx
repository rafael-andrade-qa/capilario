// Testes para fazer: as combinações dos produtos da pessoa (um teste muda uma coisa só), com os já
// feitos marcados sozinhos. Em cima, o teste escolhido (de começo, o próximo) com "Fazer este teste",
// que abre a nova finalização já com a rotina dele. Embaixo, todos em grade: uma linha por creme,
// com os nomes curtos; tocar numa combinação mostra ela em cima.
import { useMemo, useRef, useState, type Ref } from 'react'
import { PageHeader } from '../components/PageHeader'
import { PageSkeleton } from '../components/Skeleton'
import { PdfIcon, PdfShareSheet } from '../components/PdfShareSheet'
import { ProductThumb, productThumbPath } from '../components/ProductThumb'
import { brandLabel, finalizationWhen, formatShortDate, productLabel, type Experiment } from '../lib/domain'
import { testPlanPdf } from '../lib/pdf'
import { productType } from '../lib/productGuide'
import { stepLabel, type RoutineStep } from '../lib/routine'
import { href, navigate } from '../lib/router'
import { useHistory, useThumbUrls } from '../lib/state'
import { SIGNATURE } from '../lib/share'
import { MIN_TESTS, TEST_RULES, buildTestPlan, nicknames, shortName, testGrid, testHint, testShortTitle, testTitle, type PlanTest, type TestPlan as Plan } from '../lib/testPlan'

const named = (e: Experiment | undefined) => (e ? [productLabel(e), brandLabel(e) ? `(${brandLabel(e)})` : null].filter(Boolean).join(' ') : 'Produto')

/** "shampoo, condicionador e leave-in": os tipos do que fica igual (o nome, se não tiver tipo). */
function baseKinds(plan: Plan, byId: Map<string, Experiment>): string {
  const kinds = [
    ...new Set(
      plan.base.map((i) => {
        const e = byId.get(i.experimentId)
        return (e && productType(e.category)?.label.toLowerCase()) || (e ? shortName(productLabel(e)) : 'produto')
      }),
    ),
  ]
  return kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} e ${kinds.at(-1)}` : (kinds[0] ?? '')
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" focusable="false" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function TestPlan() {
  const { experiments, routines } = useHistory()
  const plan = useMemo(() => (experiments ? buildTestPlan(experiments, routines) : null), [experiments, routines])
  const byId = useMemo(() => new Map((experiments ?? []).map((e) => [e.id, e])), [experiments])
  const grid = useMemo(() => (plan ? testGrid(plan) : []), [plan])
  const paths = useMemo(() => grid.flatMap((r) => (r.shape && byId.get(r.shape) ? [productThumbPath(byId.get(r.shape)!)].filter((p): p is string => !!p) : [])), [grid, byId])
  const { urls } = useThumbUrls(paths)
  // Os parceiros (fixar e cera) aparecem em toda linha: com apelidos curtos.
  const nick = useMemo(() => {
    const ids = [...new Set((plan?.tests ?? []).flatMap((t) => t.items.filter((i) => i.step !== 'shape').map((i) => i.experimentId)))]
    const names = nicknames(ids.map((id) => (byId.get(id) ? productLabel(byId.get(id)!) : 'Produto')))
    return new Map(ids.map((id, i) => [id, names[i]]))
  }, [plan, byId])
  const [picked, setPicked] = useState<string | null>(null)
  const [pdf, setPdf] = useState(false)
  const cardRef = useRef<HTMLElement>(null)
  const back = { label: 'Voltar aos produtos', href: href('/') }
  if (!experiments || !plan) return <PageSkeleton />

  if (plan.tests.length < MIN_TESTS) {
    return (
      <main className="page tests-page">
        <PageHeader title="Testes para fazer" back={back} />
        <section className="card empty-state">
          <p className="muted">
            Os testes são montados com os seus produtos de definir e fixar (creme de pentear, geleia, gelatina, gel, mousse) e com pomada, cera ou pasta. Cadastre pelo menos dois
            deles para ver as combinações.
          </p>
          <a className="btn btn-outline-brand btn-block" href={href('/produto/novo')}>
            + Novo produto
          </a>
        </section>
      </main>
    )
  }

  const total = plan.tests.length
  const current = plan.tests.find((t) => t.key === picked) ?? plan.next ?? plan.tests[0]
  const pick = (key: string) => {
    setPicked(key)
    requestAnimationFrame(() => cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  const hasShape = grid.some((r) => r.shape)

  return (
    <main className="page tests-page">
      <PageHeader
        title="Testes para fazer"
        back={back}
        right={
          <button className="icon-btn" onClick={() => setPdf(true)} aria-label="Enviar PDF do plano de testes" title="Enviar PDF">
            <PdfIcon />
          </button>
        }
      />
      <div className="tests-head">
        <div className="tests-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={plan.doneCount} aria-label="Testes feitos">
          <span style={{ width: `${Math.round((plan.doneCount / total) * 100)}%` }} />
        </div>
        <span className="muted small tests-count">
          {plan.doneCount} de {total} feitos
        </span>
      </div>

      <TestCard anchor={cardRef} test={current} next={plan.next?.key === current.key} byId={byId} base={baseKinds(plan, byId)} />

      <section className="tests-grid" aria-label="Todas as combinações">
        <h2 className="tests-grid-title">
          Todas as combinações <span className="muted small">· toque para ver</span>
        </h2>
        {grid.map((row) => {
          const shape = row.shape ? byId.get(row.shape) : undefined
          // Os que faltam primeiro; os feitos vão para o fim da linha, marcados.
          const cells = [...row.tests.filter((t) => !t.done), ...row.tests.filter((t) => t.done)]
          const doneHere = row.tests.length - row.tests.filter((t) => !t.done).length
          return (
            <div key={row.shape ?? 'sem'} className="tests-grid-row">
              {hasShape && (
                <p className="tests-grid-head">
                  {shape ? (
                    <>
                      <ProductThumb experiment={shape} urls={urls} className="tests-grid-thumb" />
                      <span className="tests-grid-name">{shortName(productLabel(shape), true)}</span>
                    </>
                  ) : (
                    <span className="tests-grid-name">
                      Sem creme <span className="muted">· um produto só</span>
                    </span>
                  )}
                  <span className="muted small tests-grid-count">
                    {doneHere} de {row.tests.length}
                  </span>
                </p>
              )}
              <div className="tests-cells">
                {cells.map((t) => {
                  const partner = t.items.find((i) => i.step !== 'shape')
                  const name = partner ? (nick.get(partner.experimentId) ?? 'Produto') : row.shape ? 'Só ele' : 'Nada'
                  const cls = ['test-cell', t.done && 'done', plan.next?.key === t.key && 'next', current.key === t.key && 'on'].filter(Boolean).join(' ')
                  return (
                    <button key={t.key} type="button" className={cls} aria-pressed={current.key === t.key} aria-label={`${testTitle(t, byId)}${t.done ? ', feito' : ''}`} onClick={() => pick(t.key)}>
                      <span className="test-cell-mark" aria-hidden="true">
                        {t.done && <Check />}
                      </span>
                      <span className="test-cell-label">
                        {row.shape && partner && <span className="test-cell-plus">+ </span>}
                        {name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </section>

      <details className="tests-rules">
        <summary>Por que esses testes?</summary>
        <ul>
          {TEST_RULES.map((r) => (
            <li key={r.title}>
              <strong>{r.title}.</strong> {r.text}
            </li>
          ))}
          <li>
            <strong>Fica marcado sozinho.</strong> Quando você salva uma finalização com aqueles produtos, o teste conta como feito.
          </li>
        </ul>
      </details>

      {pdf && (
        <PdfShareSheet
          heading="Enviar o plano de testes"
          onClose={() => setPdf(false)}
          options={[
            {
              label: 'Plano de testes',
              summary: `${total} testes`,
              message: [`Meu plano de testes do cabelo: ${total} combinações com os meus produtos, ${plan.doneCount} já feitas.`, '', SIGNATURE].join('\n'),
              fileName: 'Plano de testes do cabelo',
              build: () => planPdf(plan, byId),
            },
          ]}
        />
      )}
    </main>
  )
}

function TestCard({ anchor, test: t, next, byId, base }: { anchor: Ref<HTMLElement>; test: PlanTest; next: boolean; byId: Map<string, Experiment>; base: string }) {
  const hint = testHint(t)
  const kicker = t.done ? 'Feito' : next ? 'Próximo teste' : 'Teste escolhido'
  return (
    <section ref={anchor} className={`card test-card ${t.done ? 'done' : ''}`} aria-label={kicker} aria-live="polite">
      <p className="test-card-kicker">
        {t.done && <Check />} {kicker}
      </p>
      <h2 className="test-card-title">{testShortTitle(t, byId)}</h2>
      {hint && <p className="muted small test-card-hint">{hint}</p>}
      <ul className="test-card-steps">
        {t.items.length ? (
          t.items.map((i) => {
            const e = byId.get(i.experimentId)
            return (
              <li key={i.experimentId}>
                <span className="test-card-step">{stepLabel(i.step)}</span>
                <span className="test-card-product">
                  {e ? productLabel(e) : 'Produto'}
                  {e && brandLabel(e) && <span className="muted"> · {brandLabel(e)}</span>}
                </span>
              </li>
            )
          })
        ) : (
          <li>
            <span className="test-card-step">Depois do banho</span>
            <span className="test-card-product">Nada</span>
          </li>
        )}
      </ul>
      {base && <p className="muted small tests-base">E o de sempre: {base}.</p>}
      {t.done ? (
        <a className="test-done-link" href={href(`/finalizacao/${t.done.id}`)}>
          Feito {/^\d/.test(finalizationWhen(t.done)) ? 'em ' : ''}
          {finalizationWhen(t.done).toLowerCase()} · ver como ficou ›
        </a>
      ) : (
        <button type="button" className="btn btn-primary btn-block test-go" onClick={() => navigate(`/rotina/nova?teste=${encodeURIComponent(t.key)}`)} aria-label={`Fazer o teste ${testTitle(t, byId)}`}>
          Fazer este teste
        </button>
      )}
    </section>
  )
}

function planPdf(plan: Plan, byId: Map<string, Experiment>) {
  const line = (i: { experimentId: string; step: RoutineStep }) => `${stepLabel(i.step)}: ${named(byId.get(i.experimentId))}`
  const baseText = plan.base.map((i) => named(byId.get(i.experimentId))).join(' · ')
  return testPlanPdf({
    banner: {
      kicker: 'Plano de testes',
      title: 'Testes para fazer',
      brand: null,
      pill: `${plan.doneCount} de ${plan.tests.length} feitos · um teste por banho`,
      heroes: [],
    },
    base: baseText || null,
    tests: plan.tests.map((t) => ({
      title: testTitle(t, byId),
      lines: t.items.length ? t.items.map(line) : ['Nada depois do banho'],
      hint: testHint(t),
      done: t.done ? `Feito em ${formatShortDate(t.done.start)}` : null,
    })),
    rules: TEST_RULES,
  })
}
