// Mostrar meus produtos: um PDF com os produtos por etapa da rotina, para mandar pro barbeiro ou
// cabeleireiro. Dá para escolher os produtos, pôr as fotos de como o cabelo fica com cada um, a
// rotina que a pessoa mais usa e um recado.
import { useMemo, useState } from 'react'
import { dayCover } from '../components/DayParts'
import { PageHeader } from '../components/PageHeader'
import { PageSkeleton } from '../components/Skeleton'
import { PdfShareSheet } from '../components/PdfShareSheet'
import { ProductThumb, productThumbPath } from '../components/ProductThumb'
import { brandLabel, formatShortDate, productLabel, type Experiment } from '../lib/domain'
import { productsPdf, type PdfPhoto, type PdfProduct } from '../lib/pdf'
import { productType } from '../lib/productGuide'
import { NO_ITEM, ROUTINE_STEPS, finalizationsWith, stepOfCategory, type Routines } from '../lib/routine'
import { href } from '../lib/router'
import { SIGNATURE } from '../lib/share'
import { useHistory, useThumbUrls } from '../lib/state'

/** Fotos de finalização por produto (as mais recentes). */
const FINALS_PER_PRODUCT = 2

const plural = (n: number) => (n === 1 ? 'finalização' : 'finalizações')

/** A rotina que a pessoa mais usa: em cada etapa, o produto que mais entrou nela. */
export function usualRoutine(experiments: Experiment[], routines: Routines): string[][] {
  const byId = new Map(experiments.map((e) => [e.id, e]))
  return ROUTINE_STEPS.flatMap(({ id, label }) => {
    const count = new Map<string, number>()
    for (const list of Object.values(routines)) for (const i of list) if (i.step === id && byId.has(i.experiment_id)) count.set(i.experiment_id, (count.get(i.experiment_id) ?? 0) + 1)
    const top = [...count].sort((a, b) => b[1] - a[1])[0]
    if (!top) return []
    const e = byId.get(top[0])!
    return [[label, productLabel(e), brandLabel(e) ?? NO_ITEM]]
  })
}

export function ProductsPdf() {
  const { experiments, routines } = useHistory()
  const shelf = useMemo(() => (experiments ?? []).filter((e) => e.product_mode === 'named'), [experiments])
  const uses = useMemo(() => new Map(shelf.map((e) => [e.id, finalizationsWith(e.id, experiments ?? [], routines)])), [shelf, experiments, routines])
  // As fotos de como fica: o Seco (ou o primeiro momento) das finalizações mais recentes com ele.
  const covers = useMemo(
    () =>
      new Map(
        shelf.map((e) => [
          e.id,
          (uses.get(e.id) ?? []).flatMap(({ finalization: f }) => {
            const c = dayCover(f)
            return c ? [{ path: c.storage_path, crop: c.crop, when: formatShortDate(f.start) }] : []
          }).slice(0, FINALS_PER_PRODUCT),
        ]),
      ),
    [shelf, uses],
  )
  const paths = useMemo(
    () => [...shelf.flatMap((e) => [productThumbPath(e)].filter((p): p is string => !!p)), ...[...covers.values()].flat().map((c) => c.path)],
    [shelf, covers],
  )
  const { urls } = useThumbUrls(paths)
  const routineRows = useMemo(() => usualRoutine(shelf, routines), [shelf, routines])

  const [pack, setPack] = useState(true)
  const [finals, setFinals] = useState(false)
  const [routine, setRoutine] = useState(true)
  const [note, setNote] = useState('')
  const [off, setOff] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)

  if (experiments === null) return <PageSkeleton />
  const back = { label: 'Voltar aos produtos', href: href('/') }
  if (!shelf.length) {
    return (
      <main className="page">
        <PageHeader title="Mostrar meus produtos" back={back} />
        <p className="muted">Cadastre os seus produtos para montar o PDF.</p>
      </main>
    )
  }

  const groups = ROUTINE_STEPS.map((s) => ({ step: s, items: shelf.filter((p) => stepOfCategory(p.category) === s.id) })).filter((g) => g.items.length)
  const chosen = shelf.filter((p) => !off.has(p.id))
  const toggle = (id: string) =>
    setOff((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  function build() {
    const n = (id: string) => uses.get(id)?.length ?? 0
    const item = (e: Experiment): PdfProduct => {
      const type = productType(e.category)?.label ?? null
      const thumb = e.photo_path ? urls[e.photo_path] : undefined
      return {
        name: productLabel(e),
        sub: [brandLabel(e), type].filter(Boolean).join(' · '),
        used: n(e.id) ? `em ${n(e.id)} ${plural(n(e.id))}` : 'ainda sem finalização',
        pack: pack && thumb ? { label: '', url: thumb, fit: 'contain' } : null,
        placeholder: type ?? 'Sem foto',
        finals: finals ? (covers.get(e.id) ?? []).flatMap((c): PdfPhoto[] => (urls[c.path] ? [{ label: c.when, url: urls[c.path], crop: c.crop }] : [])) : [],
      }
    }
    const heroes = pack
      ? [...chosen]
          .filter((e) => e.photo_path && urls[e.photo_path])
          .sort((a, b) => n(b.id) - n(a.id))
          .slice(0, 3)
          .map((e) => ({ label: '', photo: { label: '', url: urls[e.photo_path!], fit: 'contain' as const } }))
      : []
    return productsPdf({
      banner: {
        kicker: 'Meus produtos',
        title: 'Os produtos que eu uso no cabelo',
        brand: null,
        pill: `${chosen.length} ${chosen.length === 1 ? 'produto' : 'produtos'} · por etapa da rotina`,
        heroes,
      },
      quote: note.trim() || null,
      routine: routine && routineRows.length ? { title: 'Rotina que mais uso', rows: routineRows } : null,
      groups: groups.map((g) => ({ title: g.step.label, items: g.items.filter((p) => !off.has(p.id)).map(item) })).filter((g) => g.items.length),
    })
  }

  return (
    <main className="page pp-page">
      <PageHeader title="Mostrar meus produtos" back={back} />
      <p className="muted small pp-intro">Um PDF com os seus produtos, separados por etapa, para mandar pro barbeiro ou cabeleireiro.</p>

      <section className="card pp-options" aria-label="O que vai no PDF">
        <label className="pp-toggle">
          <span>Fotos das embalagens</span>
          <input type="checkbox" role="switch" checked={pack} onChange={(e) => setPack(e.target.checked)} />
        </label>
        <label className="pp-toggle">
          <span>
            Como fica com cada um
            <span className="muted small">Até {FINALS_PER_PRODUCT} fotos de finalizações por produto</span>
          </span>
          <input type="checkbox" role="switch" checked={finals} onChange={(e) => setFinals(e.target.checked)} />
        </label>
        {routineRows.length > 0 && (
          <label className="pp-toggle">
            <span>Rotina que mais uso</span>
            <input type="checkbox" role="switch" checked={routine} onChange={(e) => setRoutine(e.target.checked)} />
          </label>
        )}
        <label className="field pp-note">
          <span className="field-label">Recado (opcional)</span>
          <textarea rows={2} maxLength={300} value={note} placeholder="Tô em transição e quero manter as ondas em cima." onChange={(e) => setNote(e.target.value)} />
        </label>
      </section>

      <div className="pp-pick-head">
        <h2 className="month-title">Produtos no PDF</h2>
        <button type="button" className="link pp-all" onClick={() => setOff(off.size ? new Set() : new Set(shelf.map((p) => p.id)))}>
          {off.size ? 'Marcar todos' : 'Desmarcar todos'}
        </button>
      </div>
      {groups.map(({ step, items }) => (
        <section key={step.id} className="pp-group" aria-label={step.label}>
          <h3 className="pp-step muted small">{step.label}</h3>
          <ul className="card pp-list">
            {items.map((p) => (
              <li key={p.id}>
                <label className="pp-row">
                  <input type="checkbox" checked={!off.has(p.id)} onChange={() => toggle(p.id)} />
                  <ProductThumb experiment={p} urls={urls} className="pp-thumb" />
                  <span className="pp-text">
                    <span className="pp-name">{productLabel(p)}</span>
                    {brandLabel(p) && <span className="muted small">{brandLabel(p)}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div className="pp-cta">
        <button type="button" className="btn btn-primary btn-block" disabled={!chosen.length} onClick={() => setSending(true)}>
          {chosen.length ? `Gerar PDF · ${chosen.length} ${chosen.length === 1 ? 'produto' : 'produtos'}` : 'Escolha pelo menos um produto'}
        </button>
      </div>

      {sending && (
        <PdfShareSheet
          heading="Enviar os meus produtos"
          onClose={() => setSending(false)}
          options={[
            {
              label: 'Meus produtos',
              summary: `${chosen.length} ${chosen.length === 1 ? 'produto' : 'produtos'}`,
              message: ['Esses são os produtos que eu uso no cabelo, separados por etapa. Está tudo no PDF.', '', SIGNATURE].join('\n'),
              fileName: 'Meus produtos de cabelo',
              build,
            },
          ]}
        />
      )}
    </main>
  )
}
