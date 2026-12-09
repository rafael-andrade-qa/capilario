// "Meu cabelo": a análise geral do cabelo. Libera com 10 finalizações analisadas; cada versão
// nova pede mais 5. O app escolhe as fotos (as do melhor dia 2 recente e as da última), recorta
// e manda à função hair-report com as respostas da pessoa; as versões ficam guardadas.
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { signedUrls } from './api'
import { croppedBase64, type FinalizationAnalysis } from './analysis'
import { ANGLES, ANGLE_LABEL, STAGE_LABEL, formatShortDate, type Finalization, type Photo, type StageType } from './domain'
import { supabase } from './supabase'
import { MAX_PHOTOS, faceRatios, summarizeFace, type Answers, type FaceMeasures, type FaceRatios, type HairReportResult } from '../../supabase/functions/hair-report/core'

export {
  CHEMICAL,
  CHEMICAL_KINDS,
  CHEMICAL_WHEN,
  EMPTY_ANSWERS,
  EVERY,
  FACE_LENGTH,
  FACE_SHAPES,
  GOALS,
  HEAT,
  LENGTH,
  MAX_CUT_NOW,
  MAX_GOAL,
  MAX_NOTE,
  MIN_ANALYZED,
  WANTS,
  ZONES,
  ZONE_LABEL,
  answerLines,
  cleanAnswers,
  faceTitle,
} from '../../supabase/functions/hair-report/core'
export type { Answers, FaceMeasures, FaceReading, HairReportResult, Zone } from '../../supabase/functions/hair-report/core'

export interface HairReportStatus {
  analyzed: number
  since_last: number
  last_at: string | null
  min: number
  every: number
  ready: boolean
}

export interface HairReport {
  id: string
  created_at: string
  model: string
  analyzed: number
  answers: Answers
  result: HairReportResult
  photos: { photo_id: string; label: string }[]
}

/** Quanto falta: "faltam 3" para a primeira (de 10) ou para a próxima versão (de 5). */
export function progressOf(s: HairReportStatus): { done: number; total: number; first: boolean } {
  const first = !s.last_at
  return first ? { done: Math.min(s.analyzed, s.min), total: s.min, first } : { done: Math.min(s.since_last, s.every), total: s.every, first }
}

export async function fetchStatus(): Promise<HairReportStatus> {
  const { data, error } = await supabase.rpc('hair_report_status')
  if (error) throw new Error(error.message)
  return data as HairReportStatus
}

/** Versões, da mais recente para a mais antiga. */
export async function fetchReports(): Promise<HairReport[]> {
  const { data, error } = await supabase.from('hair_reports').select('id,created_at,model,analyzed,answers,result,photos').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as HairReport[]
}

export interface ReportPhoto {
  photo: Photo
  label: string
}

const MOMENT_ORDER: StageType[] = ['next_day', 'dry', 'wet']

function momentPhotos(f: Finalization, moment: StageType, angles: readonly string[]): ReportPhoto[] {
  const s = f.moments[moment]
  if (!s) return []
  return angles.flatMap((a) => {
    const p = s.photos.find((x) => x.angle === a)
    return p ? [{ photo: p, label: `${STAGE_LABEL[moment]} · ${ANGLE_LABEL[p.angle]} · ${formatShortDate(s.captured_at || f.start)}` }] : []
  })
}

/**
 * Fotos da análise geral (e do PDF): todos os ângulos do melhor dia 2 entre as 5 finalizações
 * analisadas mais recentes (o cabelo de agora, no melhor momento) e, da mais recente, frente e
 * costas do seco. Sem dia 2, vale o seco (ou o molhado). Até 6.
 */
export function pickPhotos(finalizations: Finalization[], analyses: Map<string, Pick<FinalizationAnalysis, 'result'>>): ReportPhoto[] {
  const analyzed = finalizations.filter((f) => analyses.has(f.id)).sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  if (!analyzed.length) return []
  const recent = analyzed.slice(0, 5)
  const withDay2 = recent.filter((f) => f.moments.next_day?.photos.length)
  const best = withDay2.reduce<Finalization | null>((top, f) => {
    const d = analyses.get(f.id)!.result.scores?.day2 ?? -1
    const t = top ? (analyses.get(top.id)!.result.scores?.day2 ?? -1) : -2
    return d > t ? f : top
  }, null)
  const ref = best ?? recent[0]
  const refMoment = MOMENT_ORDER.find((m) => ref.moments[m]?.photos.length)
  const out = refMoment ? momentPhotos(ref, refMoment, ANGLES) : []
  const latest = recent[0]
  const extraMoment = (['dry', 'next_day', 'wet'] as StageType[]).find((m) => latest.moments[m]?.photos.length && !(latest === ref && m === refMoment))
  if (extraMoment) out.push(...momentPhotos(latest, extraMoment, ['front', 'back']))
  const seen = new Set<string>()
  return out.filter((p) => !seen.has(p.photo.id) && seen.add(p.photo.id)).slice(0, MAX_PHOTOS)
}

/** Fotos de frente para medir o rosto: as mais recentes, de qualquer momento. */
export const FACE_PHOTOS = 8
export function pickFacePhotos(finalizations: Finalization[]): Photo[] {
  const out: { at: string; photo: Photo }[] = []
  for (const f of finalizations)
    for (const s of Object.values(f.moments)) {
      const p = s?.photos.find((x) => x.angle === 'front')
      if (p) out.push({ at: s!.captured_at || f.start, photo: p })
    }
  return out
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, FACE_PHOTOS)
    .map((x) => x.photo)
}

/**
 * Mede o rosto nas fotos de frente, no próprio aparelho, e devolve só os números (mediana).
 * `landmarks` é o medidor (MediaPipe no app; nos testes, um falso). Poucas fotos boas: null.
 */
export async function measureFace(photos: Photo[], landmarks: (url: string) => Promise<number[][] | null>): Promise<FaceMeasures | null> {
  if (photos.length < 3) return null
  const urls = await signedUrls(photos.map((p) => p.storage_path)).catch(() => ({}) as Record<string, string>)
  const ratios: FaceRatios[] = []
  for (const p of photos) {
    const url = urls[p.storage_path]
    const pts = url ? await landmarks(url).catch(() => null) : null
    const r = pts ? faceRatios(pts) : null
    if (r) ratios.push(r)
  }
  return summarizeFace(ratios)
}

const MESSAGES: Record<string, string> = {
  not_ready: 'A análise geral ainda não está liberada. Analise mais finalizações.',
  not_configured: 'A análise com IA ainda não foi ligada no servidor.',
  not_authenticated: 'Sua sessão expirou. Entre novamente.',
  refused: 'A IA não quis analisar agora. Tente de novo mais tarde.',
}
const GENERIC = 'Não consegui montar a análise agora. Tente de novo em instantes.'

export async function generateReport(answers: Answers, photos: ReportPhoto[]): Promise<HairReport> {
  if (!photos.length) throw new Error('Faltam fotos das finalizações analisadas.')
  const urls = await signedUrls(photos.map((p) => p.photo.storage_path))
  let images: { photo_id: string; label: string; data: string }[]
  try {
    images = await Promise.all(
      photos.map(async (p) => {
        const url = urls[p.photo.storage_path]
        if (!url) throw new Error('foto')
        return { photo_id: p.photo.id, label: p.label, data: await croppedBase64(url, p.photo.crop) }
      }),
    )
  } catch {
    throw new Error('Não consegui preparar as fotos. Confira a internet e tente de novo.')
  }
  const { data, error } = await supabase.functions.invoke<{ report: HairReport }>('hair-report', { body: { answers, images } })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await (error.context as Response).json().catch(() => ({}))
      throw new Error(MESSAGES[body?.error] ?? GENERIC)
    }
    if (error instanceof FunctionsFetchError) throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.')
    throw new Error(GENERIC)
  }
  if (!data?.report) throw new Error(GENERIC)
  return data.report
}

/** Busca de imagens do corte (abre fora do app; só o nome do corte vai na busca). */
export const searchUrl = (term: string) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(term)}`
