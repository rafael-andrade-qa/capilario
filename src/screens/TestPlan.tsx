// Testes para fazer: as combinações dos produtos da pessoa (um teste muda uma coisa só), com os já
// feitos marcados sozinhos. "Fazer este" abre a nova finalização já com a rotina do teste.
import { useMemo, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { PageSkeleton } from '../components/Skeleton'
import { PdfIcon, PdfShareSheet } from '../components/PdfShareSheet'
import { brandLabel, finalizationWhen, formatShortDate, productLabel, type Experiment } from '../lib/domain'
import { testPlanPdf } from '../lib/pdf'
import { stepLabel, type RoutineStep } from '../lib/routine'
import { href, navigate } from '../lib/router'
import { useHistory } from '../lib/state'
import { SIGNATURE } from '../lib/share'
import { MIN_TESTS, TEST_RULES, buildTestPlan, testHint, testTitle, type PlanTest, type TestPlan as Plan } from '../lib/testPlan'

const named = (e: Experiment | undefined) => (e ? [productLabel(e), brandLabel(e) ? `(${brandLabel(e)})` : null].filter(Boolean).join(' ') : 'Produto')

export function TestPlan() {
  const { experiments, routines } = useHistory()
  const plan = useMemo(() => (experiments ? buildTestPlan(experiments, routines) : null), [experiments, routines])
  const byId = useMemo(() => new Map((experiments ?? []).map((e) => [e.id, e])), [experiments])
  const [pdf, setPdf] = useState(false)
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
  const baseText = plan.base.map((i) => named(byId.get(i.experimentId))).join(' · ')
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
      <p className="muted small tests-intro">Montados com os seus produtos. Cada teste muda uma coisa só, para dar para comparar.</p>
      <div className="tests-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={plan.doneCount} aria-label="Testes feitos">
        <span style={{ width: `${Math.round((plan.doneCount / total) * 100)}%` }} />
      </div>
      <p className="muted small tests-count">
        {plan.doneCount} de {total} feitos
      </p>
      {baseText && (
        <p className="tests-base small">
          <span className="muted">Sempre igual:</span> {baseText}
        </p>
      )}

      <ol className="card tests-list" aria-label="Testes">
        {plan.tests.map((t) => (
          <TestRow key={t.key} test={t} next={plan.next?.key === t.key} byId={byId} />
        ))}
      </ol>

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
              build: () => planPdf(plan, byId, baseText),
            },
          ]}
        />
      )}
    </main>
  )
}

function TestRow({ test: t, next, byId }: { test: PlanTest; next: boolean; byId: Map<string, Experiment> }) {
  const title = testTitle(t, byId)
  const hint = testHint(t)
  return (
    <li className={`test-row ${t.done ? 'done' : ''} ${next ? 'next' : ''}`} aria-label={`${title}${t.done ? ', feito' : ''}`}>
      <span className="test-check" aria-hidden="true">
        {t.done && (
          <svg viewBox="0 0 16 16" width="13" height="13" focusable="false">
            <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <div className="test-body">
        <p className="test-title">
          {title}
          {next && <span className="test-next"> · próximo</span>}
        </p>
        {hint && <p className="muted small test-hint">{hint}</p>}
        <div className="test-chips">
          {t.items.length ? (
            t.items.map((i) => (
              <span key={i.experimentId} className="test-chip">
                {stepLabel(i.step)} · {named(byId.get(i.experimentId))}
              </span>
            ))
          ) : (
            <span className="test-chip">Nada depois do banho</span>
          )}
        </div>
        {t.done && (
          <a className="small test-done-link" href={href(`/finalizacao/${t.done.id}`)}>
            Feito {/^\d/.test(finalizationWhen(t.done)) ? 'em ' : ''}
            {finalizationWhen(t.done).toLowerCase()} ›
          </a>
        )}
      </div>
      {!t.done && (
        <button type="button" className={`btn btn-small ${next ? 'btn-primary' : 'btn-outline-brand'} test-go`} onClick={() => navigate(`/rotina/nova?teste=${encodeURIComponent(t.key)}`)} aria-label={`Fazer o teste ${title}`}>
          Fazer este
        </button>
      )}
    </li>
  )
}

function planPdf(plan: Plan, byId: Map<string, Experiment>, baseText: string) {
  const line = (i: { experimentId: string; step: RoutineStep }) => `${stepLabel(i.step)}: ${named(byId.get(i.experimentId))}`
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
