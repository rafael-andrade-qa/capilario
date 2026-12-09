// Função "hair-report" (Supabase Edge Function, Deno): a análise geral do cabelo ("Meu cabelo").
// Recebe { answers, images: [{ photo_id, label, data }] } do app, com a sessão do usuário.
// Confere que a versão está liberada (10 finalizações analisadas, ou +5 desde a última), junta
// todas as análises (texto), manda com as fotos à IA e guarda a ficha em hair_reports. Tudo no
// banco acontece como o próprio usuário (RLS normal; o próprio banco recusa versão não liberada).
//
// Segredos opcionais: HAIR_REPORT_MODEL (senão ANALYZE_MODEL; padrão claude-sonnet-5-5),
// HAIR_REPORT_EFFORT (padrão medium).
import Anthropic from '@anthropic-ai/sdk'
import { costUsd } from '../analyze-finalization/core.ts'
import { MAX_ANALYSES, REPORT_SCHEMA, ReportError, SYSTEM_PROMPT, buildContent, parseResult, validateInput, type PastAnalysis, type ReportInput, type Turn } from './core.ts'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } })
}

function userHeaders(req: Request): Record<string, string> | null {
  const auth = req.headers.get('authorization') ?? ''
  const apikey = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  if (!auth.startsWith('Bearer ') || !apikey) return null
  return { authorization: auth, apikey, 'content-type': 'application/json' }
}

const rest = (path: string) => `${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`

class HttpError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function getJson<T>(headers: Record<string, string>, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(rest(path), { ...init, headers })
  if (res.status === 401 || res.status === 403) throw new HttpError(401, 'not_authenticated')
  if (!res.ok) throw new Error(`rest_${res.status}`)
  return (await res.json()) as T
}

const DAY = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })
const STEP_LABEL: Record<string, string> = { wash: 'Lavar', condition: 'Condicionar', mask: 'Máscara', prep: 'Preparar', shape: 'Definir', hold: 'Fixar', finish: 'Finalizar' }

interface AnalysisRow {
  finalization_id: string
  created_at: string
  result: Record<string, unknown>
}

/** Todas as análises da pessoa, com a data da finalização, o clima do seco e a rotina. */
async function pastAnalyses(headers: Record<string, string>): Promise<PastAnalysis[]> {
  const rows = await getJson<AnalysisRow[]>(headers, `finalization_analyses?select=finalization_id,created_at,result&order=created_at.desc&limit=${MAX_ANALYSES}`)
  if (!rows.length) return []
  const ids = rows.map((r) => r.finalization_id).join(',')
  const [stages, items] = await Promise.all([
    getJson<{ finalization_id: string; stage_type: string; captured_at: string; humidity: number | null }[]>(
      headers,
      `stages?finalization_id=in.(${ids})&select=finalization_id,stage_type,captured_at,humidity&order=captured_at`,
    ),
    getJson<{ finalization_id: string; step: string; experiment_id: string }[]>(headers, `routine_items?finalization_id=in.(${ids})&select=finalization_id,step,experiment_id&order=position`),
  ])
  const expIds = [...new Set(items.map((i) => i.experiment_id))]
  const products = expIds.length
    ? await getJson<{ id: string; product_name: string | null; brand: string | null }[]>(headers, `experiments?id=in.(${expIds.join(',')})&select=id,product_name,brand`)
    : []
  const name = new Map(products.map((p) => [p.id, p.brand ? `${p.product_name} (${p.brand})` : (p.product_name ?? 'produto')]))
  const order = Object.keys(STEP_LABEL)
  const routine = (fid: string) => {
    const mine = items.filter((i) => i.finalization_id === fid)
    const parts = order.flatMap((step) => {
      const l = mine.filter((i) => i.step === step).map((i) => name.get(i.experiment_id) ?? 'produto')
      return l.length ? [`${STEP_LABEL[step]}: ${l.join(', ')}`] : []
    })
    return parts.length ? parts.join(' · ') : null
  }
  const past = rows.map((r) => {
    const mine = stages.filter((s) => s.finalization_id === r.finalization_id)
    const start = mine[0]?.captured_at ?? r.created_at
    const dry = mine.find((s) => s.stage_type === 'dry') ?? mine[0]
    const res = r.result
    const notes = (res.notes ?? {}) as Record<string, string>
    const s = (res.scores ?? {}) as PastAnalysis['scores']
    return {
      start,
      p: {
        when: DAY.format(new Date(start)),
        routine: routine(r.finalization_id),
        product: String(res.product ?? ''),
        hair_type: String(res.hair_type ?? ''),
        tendency: String(res.tendency ?? ''),
        traits: Array.isArray(res.traits) ? res.traits.map(String) : [],
        scores: { definition: Number(s.definition ?? 0), frizz_control: Number(s.frizz_control ?? 0), volume: Number(s.volume ?? 0), day2: s.day2 ?? null },
        summary: String(res.summary ?? ''),
        dry: String(notes.dry ?? ''),
        next_day: String(notes.next_day ?? ''),
        weather: dry?.humidity != null ? `${dry.humidity}% de umidade no seco` : null,
      } satisfies PastAnalysis,
    }
  })
  return past.sort((a, b) => a.start.localeCompare(b.start)).map((x) => x.p)
}

async function askClaude(apiKey: string, content: unknown[], images: number): Promise<{ turn: Turn; model: string }> {
  const client = new Anthropic({ apiKey, baseURL: Deno.env.get('ANTHROPIC_BASE_URL') || undefined, maxRetries: 0, timeout: 150_000 })
  const model = Deno.env.get('HAIR_REPORT_MODEL') || Deno.env.get('ANALYZE_MODEL') || 'claude-sonnet-5-5'
  const effort = Deno.env.get('HAIR_REPORT_EFFORT') || 'medium'
  const fallback = /^claude-(opus-5-5|sonnet-5-5|fable-5-2)$/.test(model)
  // deno-lint-ignore no-explicit-any
  const params: any = {
    model,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content }],
    output_config: { effort, format: { type: 'json_schema', schema: REPORT_SCHEMA } },
    ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  }
  // deno-lint-ignore no-explicit-any
  const turn: any = fallback ? await client.beta.messages.create(params) : await client.messages.create(params)
  const used = typeof turn.model === 'string' && turn.model ? turn.model : model
  console.log('hair-report', `model=${used} effort=${effort} imgs=${images} in=${turn.usage?.input_tokens ?? 0} out=${turn.usage?.output_tokens ?? 0} stop=${turn.stop_reason}`)
  return { turn, model: used }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return reply(503, { error: 'not_configured' })
  const headers = userHeaders(req)
  if (!headers) return reply(401, { error: 'not_authenticated' })

  let input: ReportInput
  try {
    input = validateInput(await req.json())
  } catch {
    return reply(400, { error: 'invalid_input' })
  }

  try {
    const status = await getJson<{ ready: boolean; analyzed: number }>(headers, 'rpc/hair_report_status', { method: 'POST', body: '{}' })
    if (!status?.ready) return reply(409, { error: 'not_ready' })
    // As fotos precisam ser da pessoa (o RLS só devolve as dela).
    const mine = await getJson<{ id: string }[]>(headers, `photos?id=in.(${input.images.map((i) => i.photo_id).join(',')})&select=id`)
    if (mine.length !== input.images.length) return reply(400, { error: 'invalid_input' })

    const past = await pastAnalyses(headers)
    const { turn, model } = await askClaude(apiKey, buildContent(input, past), input.images.length)
    const result = parseResult(turn, !!input.answers.face)
    const usage = { input_tokens: turn.usage?.input_tokens ?? 0, output_tokens: turn.usage?.output_tokens ?? 0, cost_usd: costUsd(model, turn.usage) }

    const save = await fetch(rest('hair_reports'), {
      method: 'POST',
      headers: { ...headers, prefer: 'return=representation' },
      body: JSON.stringify({
        model,
        analyzed: status.analyzed,
        answers: input.answers,
        result,
        photos: input.images.map((i) => ({ photo_id: i.photo_id, label: i.label })),
        usage,
      }),
    })
    if (save.status === 401 || save.status === 403) return reply(409, { error: 'not_ready' })
    if (!save.ok) throw new Error(`save_${save.status} ${await save.text()}`)
    const [row] = await save.json()
    return reply(200, { report: row })
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { error: e.message })
    const code = e instanceof ReportError ? e.code : 'ai_failed'
    console.error('hair-report', code, (e as Error).message)
    return reply(code === 'invalid_input' ? 400 : 502, { error: code })
  }
})
