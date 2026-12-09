// Meu cabelo: a análise geral, que junta todas as finalizações analisadas pela IA numa ficha do
// cabelo (tipo, cada região, histórico, o que pedir no corte) e vira PDF para o barbeiro.
// Trancada até 10 finalizações analisadas; cada versão nova pede mais 5 (as antigas ficam).
import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { PageSkeleton } from '../components/Skeleton'
import { PdfIcon, PdfShareSheet } from '../components/PdfShareSheet'
import { PhotoView } from '../components/PhotoView'
import { fetchAnalyses } from '../lib/analysis'
import { faceLandmarksUrl } from '../lib/faces'
import type { Photo } from '../lib/domain'
import {
  CHEMICAL,
  CHEMICAL_KINDS,
  CHEMICAL_WHEN,
  EMPTY_ANSWERS,
  FACE_SHAPES,
  GOALS,
  HEAT,
  LENGTH,
  MAX_CUT_NOW,
  MAX_GOAL,
  MAX_NOTE,
  WANTS,
  ZONES,
  ZONE_LABEL,
  answerLines,
  faceTitle,
  fetchReports,
  fetchStatus,
  generateReport,
  measureFace,
  pickFacePhotos,
  pickPhotos,
  progressOf,
  searchUrl,
  type Answers,
  type FaceReading,
  type HairReport as Report,
  type HairReportStatus,
  type ReportPhoto,
} from '../lib/hairReport'
import { hairReportPdf } from '../lib/pdf'
import { allFinalizations } from '../lib/routine'
import { href } from '../lib/router'
import { SIGNATURE } from '../lib/share'
import { useHistory, useThumbUrls } from '../lib/state'

const back = { label: 'Voltar ao diário', href: href('/') }
const dateOf = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
/** O objetivo em primeira pessoa (da IA); sem ele, as palavras da pessoa ou o que ela marcou. */
function goalOf(r: Report): string {
  const a = r.answers
  return r.result.goal || a.goal_text || (a.goals ?? []).filter((g) => g in GOALS).map((g) => GOALS[g]).join('; ')
}
/** "Tende a retangular. Rosto mais longo que largo… Traços: entradas, …" (tela e PDF). */
function faceText(f: FaceReading): string {
  return [f.second ? `Tende a ${FACE_SHAPES[f.second].toLowerCase()}.` : '', f.why, f.features.length ? `Traços: ${f.features.join(', ')}.` : ''].filter(Boolean).join(' ')
}
const titleOf = (r: Report) => [r.result.hair_type, r.result.tendency].filter(Boolean).join(' · ')

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className="hr-progress">
      <div className="tests-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
        <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>
      <span className="muted small">
        {done} de {total}
      </span>
    </div>
  )
}

export function HairReport() {
  const { experiments } = useHistory()
  const [status, setStatus] = useState<HairReportStatus | null>(null)
  const [reports, setReports] = useState<Report[] | null>(null)
  const [analyses, setAnalyses] = useState<Awaited<ReturnType<typeof fetchAnalyses>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [pdf, setPdf] = useState(false)

  const finals = useMemo(() => (experiments ? allFinalizations(experiments).map((x) => x.finalization) : []), [experiments])
  const finalIds = useMemo(() => finals.map((f) => f.id).join(','), [finals])

  useEffect(() => {
    let alive = true
    Promise.all([fetchStatus(), fetchReports()])
      .then(([s, r]) => {
        if (!alive) return
        setStatus(s)
        setReports(r)
      })
      .catch(() => alive && setError('Não consegui carregar a análise geral. Confira a internet.'))
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    if (!experiments) return
    let alive = true
    fetchAnalyses(finalIds ? finalIds.split(',') : [])
      .then((a) => alive && setAnalyses(a))
      .catch(() => alive && setAnalyses(new Map()))
    return () => {
      alive = false
    }
  }, [experiments, finalIds])

  // Fotos de qualquer finalização, por id (a versão guarda só o id da foto).
  const photoById = useMemo(() => {
    const m = new Map<string, Photo>()
    for (const f of finals) for (const s of Object.values(f.moments)) for (const p of s?.photos ?? []) m.set(p.id, p)
    return m
  }, [finals])
  const picked = useMemo(() => (analyses ? pickPhotos(finals, analyses) : []), [finals, analyses])
  const facePhotos = useMemo(() => pickFacePhotos(finals), [finals])
  const report = reports?.find((r) => r.id === view) ?? reports?.[0] ?? null
  const reportPhotos = useMemo(
    () => (report ? report.photos.flatMap((p) => (photoById.get(p.photo_id) ? [{ photo: photoById.get(p.photo_id)!, label: p.label }] : [])) : []),
    [report, photoById],
  )
  const { urls } = useThumbUrls([...picked, ...reportPhotos].map((p) => p.photo.storage_path))

  if (error) {
    return (
      <main className="page">
        <PageHeader title="Meu cabelo" back={back} />
        <p className="alert alert-error">{error}</p>
      </main>
    )
  }
  if (!status || !reports || !experiments) return <PageSkeleton />

  const latest = reports[0] ?? null
  const progress = progressOf(status)

  if (!latest && !status.ready) return <Locked status={status} />

  if (!latest || editing) {
    return (
      <ReportForm
        initial={latest?.answers ?? EMPTY_ANSWERS}
        photos={picked}
        facePhotos={facePhotos}
        urls={urls}
        analyzed={status.analyzed}
        onCancel={latest ? () => setEditing(false) : null}
        onDone={(r) => {
          setReports((list) => [r, ...(list ?? [])])
          setStatus((s) => (s ? { ...s, since_last: 0, last_at: r.created_at, ready: false } : s))
          setView(null)
          setEditing(false)
          window.scrollTo({ top: 0 })
        }}
      />
    )
  }

  const shown = report ?? latest
  const res = shown.result
  const isLatest = shown.id === latest.id
  const facts = answerLines(shown.answers)

  return (
    <main className="page hr-page">
      <PageHeader
        title="Meu cabelo"
        back={back}
        right={
          <button className="icon-btn" onClick={() => setPdf(true)} aria-label="Enviar pro barbeiro em PDF" title="Enviar em PDF">
            <PdfIcon />
          </button>
        }
      />

      <section className="card hr-hero" aria-label="Seu cabelo">
        <span className="hr-kicker">{isLatest ? 'Seu cabelo hoje' : `Versão de ${dateOf(shown.created_at)}`}</span>
        <h2 className="hr-type">{res.hair_type}</h2>
        {res.tendency && <p className="hr-tendency">{res.tendency}</p>}
        {res.traits.length > 0 && (
          <ul className="hr-traits" aria-label="Características">
            {res.traits.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {res.evolution && <p className="muted small hr-evolution">{res.evolution}</p>}
      </section>

      {res.summary && <p className="hr-summary">{res.summary}</p>}

      {goalOf(shown) && (
        <section className="hr-section" aria-label="Seu objetivo">
          <h3 className="hr-title">Seu objetivo</h3>
          <blockquote className="hr-goal">{goalOf(shown)}</blockquote>
        </section>
      )}

      {res.face && (
        <section className="hr-section" aria-label="Formato do rosto">
          <h3 className="hr-title">Formato do rosto</h3>
          <div className="card hr-face">
            <strong className="hr-face-title">{faceTitle(res.face, shown.answers.face)}</strong>
            {res.face.second && <span className="muted small">tende a {FACE_SHAPES[res.face.second].toLowerCase()}</span>}
            {res.face.why && <p>{res.face.why}</p>}
            {res.face.features.length > 0 && (
              <ul className="hr-traits" aria-label="Traços do rosto">
                {res.face.features.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            <p className="muted small">
              Medido em {shown.answers.face?.photos ?? 'várias'} fotos de frente, no seu celular. Não bate com o que você vê no espelho? Na próxima versão, conte em "Quer
              contar mais alguma coisa?".
            </p>
          </div>
        </section>
      )}

      {reportPhotos.length > 0 && (
        <div className="hr-photos" role="group" aria-label="Fotos usadas">
          {reportPhotos.map((p) => (
            <figure key={p.photo.id} className="hr-photo">
              <PhotoView url={urls[p.photo.storage_path]} crop={p.photo.crop} alt={p.label} />
              <figcaption className="muted">{p.label}</figcaption>
            </figure>
          ))}
        </div>
      )}

      {ZONES.some((z) => res.zones[z]) && (
        <section className="hr-section" aria-label="Por região">
          <h3 className="hr-title">Por região</h3>
          <div className="hr-zones">
            {ZONES.filter((z) => res.zones[z]).map((z) => (
              <div key={z} className="hr-zone">
                <strong>{ZONE_LABEL[z]}</strong>
                <span>{res.zones[z]}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {res.behavior.length > 0 && (
        <section className="hr-section" aria-label="Como ele se comporta">
          <h3 className="hr-title">Como ele se comporta</h3>
          <ul className="hr-list">
            {res.behavior.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>
      )}

      {(res.history || facts.length > 0) && (
        <section className="hr-section" aria-label="Histórico">
          <h3 className="hr-title">Histórico</h3>
          {res.history && <p>{res.history}</p>}
          {facts.length > 0 && (
            <dl className="hr-facts">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt className="muted small">{f.label}</dt>
                  <dd>{f.text}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {(res.consider.length > 0 || res.avoid.length > 0) && (
        <section className="card hr-barber" aria-label="Para o barbeiro">
          <h3 className="hr-title">Para o barbeiro ou cabeleireiro</h3>
          {res.consider.length > 0 && (
            <>
              <p className="hr-sub">Vale considerar no corte</p>
              <ul className="hr-list">
                {res.consider.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          )}
          {res.avoid.length > 0 && (
            <>
              <p className="hr-sub">Evitar</p>
              <ul className="hr-list hr-avoid">
                {res.avoid.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {res.styles.length > 0 && (
        <section className="hr-section" aria-label="Cortes para pesquisar">
          <h3 className="hr-title">Cortes para pesquisar</h3>
          <ul className="hr-styles">
            {res.styles.map((s) => (
              <li key={s.name}>
                <span className="hr-style-text">
                  <strong>{s.name}</strong>
                  <span className="muted small">{s.why}</span>
                </span>
                <a className="link small hr-style-link" href={searchUrl(s.search || s.name)} target="_blank" rel="noopener noreferrer" aria-label={`Ver fotos de ${s.name}`}>
                  Ver fotos ›
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {res.routine && (
        <section className="hr-section" aria-label="Sua rotina">
          <h3 className="hr-title">Sua rotina</h3>
          <p>{res.routine}</p>
        </section>
      )}

      <div className="hr-cta">
        <button type="button" className="btn btn-primary btn-block" onClick={() => setPdf(true)}>
          Enviar pro barbeiro (PDF)
        </button>
      </div>

      <section className="card hr-next" aria-label="Próxima versão">
        {status.ready ? (
          <>
            <p>
              <strong>Nova versão liberada.</strong> <span className="muted">Já são {status.since_last} finalizações analisadas desde a última.</span>
            </p>
            <button type="button" className="btn btn-outline-brand btn-block" onClick={() => setEditing(true)}>
              Gerar nova versão
            </button>
          </>
        ) : (
          <>
            <p className="muted small">A próxima versão libera com mais {progress.total - progress.done} finalizações analisadas. Assim dá para ver o cabelo mudando.</p>
            <Progress done={progress.done} total={progress.total} label="Finalizações para a próxima versão" />
          </>
        )}
      </section>

      {reports.length > 1 && (
        <section className="hr-section" aria-label="Versões">
          <h3 className="hr-title">Versões</h3>
          <ul className="card hr-versions">
            {reports.map((r) => (
              <li key={r.id}>
                <button type="button" className={`hr-version ${r.id === shown.id ? 'on' : ''}`} aria-pressed={r.id === shown.id} onClick={() => setView(r.id)}>
                  <span>{dateOf(r.created_at)}</span>
                  <span className="muted small">{titleOf(r)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="muted small hr-credit">
        Leitura feita por IA a partir de {shown.analyzed} finalizações analisadas, em {dateOf(shown.created_at)}. Quem decide o corte é o profissional.
      </p>

      {pdf && (
        <PdfShareSheet
          heading="Enviar pro barbeiro"
          onClose={() => setPdf(false)}
          options={[
            {
              label: 'Meu cabelo',
              summary: `Ficha do cabelo · ${titleOf(shown)}`,
              message: ['Oi! Antes do corte, essa é a ficha do meu cabelo: tipo, como cada parte se comporta, meu histórico e o que eu quero. Está tudo no PDF.', '', SIGNATURE].join('\n'),
              fileName: 'Meu cabelo - ficha para o corte',
              build: () => buildPdf(shown, reportPhotos, urls),
            },
          ]}
        />
      )}
    </main>
  )
}

function buildPdf(r: Report, photos: ReportPhoto[], urls: Record<string, string>) {
  const res = r.result
  const shots = photos.flatMap((p) => (urls[p.photo.storage_path] ? [{ label: p.label, url: urls[p.photo.storage_path], crop: p.photo.crop }] : []))
  const a = r.answers
  const wants = [a.wants.filter((w) => w in WANTS).map((w) => WANTS[w]).join('; '), a.length ? LENGTH[a.length] : '', a.note].filter(Boolean).join('. ')
  return hairReportPdf({
    banner: {
      kicker: 'Ficha do cabelo · para o corte',
      title: res.hair_type,
      brand: res.tendency || null,
      pill: `Baseada em ${r.analyzed} finalizações analisadas · ${dateOf(r.created_at)}`,
      heroes: shots.slice(0, 3).map((s) => ({ label: '', photo: s })),
    },
    report: {
      traits: res.traits,
      evolution: res.evolution,
      zones: ZONES.map((z) => ({ label: ZONE_LABEL[z], text: res.zones[z] })),
      behavior: res.behavior,
      history: res.history,
      facts: answerLines(a)
        .filter((f) => !['Objetivo', 'Quer do próximo corte', 'Recado', 'Comprimento'].includes(f.label))
        .map((f) => [f.label.split(' (')[0], f.text]),
      goal: goalOf(r) || null,
      wants: wants || null,
      face: res.face ? { title: `Rosto ${faceTitle(res.face, a.face).toLowerCase()}`, text: faceText(res.face) } : null,
      consider: res.consider,
      avoid: res.avoid,
      styles: res.styles,
      routine: res.routine,
      photos: shots,
      credit: `Leitura feita por IA a partir de ${r.analyzed} finalizações fotografadas no Capilário. Quem decide o corte é o profissional.`,
    },
  })
}

function Locked({ status }: { status: HairReportStatus }) {
  const left = Math.max(0, status.min - status.analyzed)
  return (
    <main className="page hr-page">
      <PageHeader title="Meu cabelo" back={back} />
      <section className="card hr-locked">
        <h2 className="hr-locked-title">Análise geral do cabelo</h2>
        <p className="muted">
          Com {status.min} finalizações analisadas pela IA, o Capilário junta tudo numa ficha do seu cabelo. Dá para mandar em PDF pro barbeiro ou cabeleireiro.
        </p>
        <Progress done={Math.min(status.analyzed, status.min)} total={status.min} label="Finalizações analisadas" />
        <p className="small">
          {left === 1 ? 'Falta 1 finalização analisada.' : `Faltam ${left} finalizações analisadas.`}{' '}
          <span className="muted">Para analisar, abra um dia no Diário e toque em Analisar com IA.</span>
        </p>
      </section>
      <section className="hr-section" aria-label="O que vem na análise">
        <h3 className="hr-title">O que vem na ficha</h3>
        <ul className="hr-list">
          <li>Seu tipo de cabelo e para onde ele está indo</li>
          <li>Como a nuca, as laterais, o topo e a frente se comportam</li>
          <li>O que pedir no corte, o que evitar e cortes para pesquisar</li>
          <li>Um PDF para mandar pro barbeiro antes de cortar</li>
        </ul>
      </section>
    </main>
  )
}

/** Botões de escolha (um só ou vários), como os da rotina. */
function Choices<K extends string>({
  label,
  hint,
  options,
  value,
  onChange,
  multi = false,
}: {
  label: string
  hint?: string
  options: Record<K, string>
  value: K[]
  onChange: (v: K[]) => void
  multi?: boolean
}) {
  const keys = Object.keys(options) as K[]
  return (
    <fieldset className="field hr-q">
      <legend>{label}</legend>
      {hint && <p className="muted small hr-hint">{hint}</p>}
      <div className="hr-choices" role={multi ? 'group' : 'radiogroup'} aria-label={label}>
        {keys.map((k) => {
          const on = value.includes(k)
          const toggle = () => onChange(multi ? (on ? value.filter((x) => x !== k) : [...value, k]) : on ? [] : [k])
          return multi ? (
            <button key={k} type="button" className={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={toggle}>
              {options[k]}
            </button>
          ) : (
            <button key={k} type="button" role="radio" aria-checked={on} className={`chip-btn ${on ? 'on' : ''}`} onClick={toggle}>
              {options[k]}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

const FACE_OK = { yes: 'Sim, pode medir', no: 'Agora não' } as const

function ReportForm({
  initial,
  photos,
  facePhotos,
  urls,
  analyzed,
  onCancel,
  onDone,
}: {
  initial: Answers
  photos: ReportPhoto[]
  facePhotos: Photo[]
  urls: Record<string, string>
  analyzed: number
  onCancel: (() => void) | null
  onDone: (r: Report) => void
}) {
  const [a, setA] = useState<Answers>({ ...EMPTY_ANSWERS, ...initial })
  const [busy, setBusy] = useState<'' | 'face' | 'ai'>('')
  const [faceOk, setFaceOk] = useState<keyof typeof FACE_OK | ''>(initial.face ? 'yes' : '')
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof Answers>(k: K, v: Answers[K]) => setA((x) => ({ ...x, [k]: v }))
  const one = <T extends string>(v: T | '') => (v ? [v] : [])
  const treated = a.chemical === 'has' || a.chemical === 'cut'

  async function submit() {
    setError(null)
    try {
      // O rosto é medido aqui no aparelho; só os números vão junto (e só com o ok da pessoa).
      let face = null
      if (faceOk === 'yes') {
        setBusy('face')
        face = await measureFace(facePhotos, faceLandmarksUrl).catch(() => null)
      }
      setBusy('ai')
      onDone(await generateReport({ ...a, face }, photos))
    } catch (e) {
      setError((e as Error).message)
      setBusy('')
    }
  }

  return (
    <main className="page hr-page">
      <PageHeader title="Meu cabelo" back={onCancel ? { label: 'Cancelar', onClick: onCancel } : back} />
      <section className="card hr-intro">
        <h2 className="hr-locked-title">{onCancel ? 'Nova versão da análise' : 'Sua análise geral está liberada'}</h2>
        <p className="muted">
          A IA vai juntar as suas {analyzed} finalizações analisadas. Antes, umas perguntas rápidas: elas ajudam na leitura e vão junto no PDF para o barbeiro. Pode pular o que
          não souber.
        </p>
      </section>

      <div className="hr-form">
        <Choices
          label="Qual é o seu objetivo com o cabelo?"
          hint="Marque quantas quiser"
          options={GOALS}
          value={a.goals}
          onChange={(v) => set('goals', v)}
          multi
        />
        <label className="field hr-q">
          <span>Conta com as suas palavras</span>
          <textarea
            rows={3}
            maxLength={MAX_GOAL}
            value={a.goal_text}
            placeholder="Ex.: quero um cabelo prático: tomo banho, passo os produtos e ele seca do jeito que eu gosto, pronto pro dia todo."
            onChange={(e) => set('goal_text', e.target.value)}
          />
        </label>
        <Choices
          label="Já fez alguma química no cabelo?"
          hint="Progressiva, selagem, botox capilar, relaxamento, luzes, tintura…"
          options={CHEMICAL}
          value={one(a.chemical)}
          onChange={(v) => set('chemical', v[0] ?? '')}
        />
        {treated && (
          <>
            <Choices label="Qual?" options={CHEMICAL_KINDS} value={a.chemical_kinds} onChange={(v) => set('chemical_kinds', v)} multi />
            <Choices label="Quando foi a última vez?" options={CHEMICAL_WHEN} value={one(a.chemical_when)} onChange={(v) => set('chemical_when', v[0] ?? '')} />
          </>
        )}
        <Choices
          label="E calor no cabelo?"
          hint="Secador, escova, escova giratória ou chapinha"
          options={HEAT}
          value={one(a.heat)}
          onChange={(v) => set('heat', v[0] ?? '')}
        />
        <label className="field hr-q">
          <span>Como é o seu corte hoje?</span>
          <input
            type="text"
            maxLength={MAX_CUT_NOW}
            value={a.cut_now}
            placeholder="Ex.: laterais curtas, comprido em cima, penteado para trás"
            onChange={(e) => set('cut_now', e.target.value)}
          />
        </label>
        <Choices label="E o comprimento?" options={LENGTH} value={one(a.length)} onChange={(v) => set('length', v[0] ?? '')} />
        <Choices label="O que você quer do próximo corte?" hint="Marque quantas quiser" options={WANTS} value={a.wants} onChange={(v) => set('wants', v)} multi />
        {facePhotos.length >= 3 && (
          <Choices
            label="Quer incluir o formato do rosto?"
            hint="O corte também depende do rosto. O app mede o seu nas fotos de frente, aqui no celular, e guarda só o resultado (ex.: oval alongado), nunca o mapa do rosto."
            options={FACE_OK}
            value={one(faceOk)}
            onChange={(v) => setFaceOk(v[0] ?? '')}
          />
        )}
        <label className="field hr-q">
          <span>Quer contar mais alguma coisa?</span>
          <textarea rows={2} maxLength={MAX_NOTE} value={a.note} placeholder="Ex.: tenho um redemoinho na coroa" onChange={(e) => set('note', e.target.value)} />
        </label>

        {photos.length > 0 && (
          <div className="hr-q">
            <p className="field-label">Fotos que vão junto</p>
            <p className="muted small hr-hint">As do seu melhor dia 2 recente e as da última finalização.</p>
            <div className="hr-photos hr-photos-small">
              {photos.map((p) => (
                <figure key={p.photo.id} className="hr-photo">
                  <PhotoView url={urls[p.photo.storage_path]} crop={p.photo.crop} alt={p.label} />
                </figure>
              ))}
            </div>
          </div>
        )}
      </div>

      {error && <p className="alert alert-error">{error}</p>}
      <div className="hr-cta">
        <button type="button" className="btn btn-primary btn-block" disabled={!!busy || !photos.length} onClick={() => void submit()}>
          {busy === 'face' ? 'Medindo o rosto…' : busy ? 'Juntando as suas análises…' : 'Gerar minha análise geral'}
        </button>
        {busy && <p className="muted small center">Leva uns 30 segundos. Não feche o app.</p>}
      </div>
    </main>
  )
}
