// Meu cabelo: o núcleo da função (respostas, pedido, leitura) e a escolha das fotos no app.
import { describe, expect, it } from 'vitest'
import { ReportError, answerLines, buildContent, cleanAnswers, parseResult, validateInput, type PastAnalysis } from '../../supabase/functions/hair-report/core'
import { pickPhotos, progressOf } from './hairReport'
import type { Finalization, Photo, Stage, StageType } from './domain'

const ID = '6e66cb89-35fa-42ed-833c-e34df5b50cbb'
const ID2 = '7e66cb89-35fa-42ed-833c-e34df5b50cbb'

describe('respostas', () => {
  it('limpa valores desconhecidos e tira tipo e data de química de quem nunca fez', () => {
    const a = cleanAnswers({ chemical: 'never', chemical_kinds: ['selagem'], chemical_when: 'lt3', heat: 'x', wants: ['waves', 'nada', 'waves'], cut_now: '  curto   dos lados ', note: 7 })
    expect(a).toEqual({ goals: [], goal_text: '', chemical: 'never', chemical_kinds: [], chemical_when: '', heat: '', cut_now: 'curto dos lados', length: '', wants: ['waves'], note: '' })
  })
  it('vira linhas legíveis (só o que foi respondido)', () => {
    const a = cleanAnswers({ goals: ['practical', 'x'], goal_text: ' Lavo e  esqueço ', chemical: 'has', chemical_kinds: ['selagem', 'progressiva'], chemical_when: '6to12', heat: 'stopped', wants: ['waves', 'fringe'] })
    expect(answerLines(a)).toEqual([
      { label: 'Objetivo', text: 'Lavar, finalizar e esquecer o dia todo. "Lavo e esqueço"' },
      { label: 'Química', text: 'Já fiz e ainda tenho cabelo com química (Selagem, Progressiva); última há 6 meses a 1 ano' },
      { label: 'Calor (secador, escova, chapinha)', text: 'Usava quase todo dia, parei' },
      { label: 'Quer do próximo corte', text: 'Ondas e cachos mais marcados; Usar para a frente ou com franja' },
    ])
    expect(answerLines(cleanAnswers({}))).toEqual([])
  })
})

describe('validateInput', () => {
  const img = (photo_id: string) => ({ photo_id, label: 'Dia seguinte · Frente · 06/12', data: 'AAAA' })
  it('aceita até 6 fotos', () => {
    expect(validateInput({ answers: {}, images: [img(ID), img(ID2)] }).images).toHaveLength(2)
  })
  it('recusa sem fotos, repetidas, id inválido ou base64 quebrado', () => {
    expect(() => validateInput({ answers: {}, images: [] })).toThrow(ReportError)
    expect(() => validateInput({ answers: {}, images: [img(ID), img(ID)] })).toThrow(ReportError)
    expect(() => validateInput({ answers: {}, images: [img('x')] })).toThrow(ReportError)
    expect(() => validateInput({ answers: {}, images: [{ ...img(ID), data: 'não é' }] })).toThrow(ReportError)
    expect(() => validateInput({ answers: {}, images: Array.from({ length: 7 }, (_, i) => img(ID.replace('6e', `${i}e`))) })).toThrow(ReportError)
  })
})

describe('buildContent', () => {
  it('leva as respostas, as análises em ordem e cada foto com o rótulo antes', () => {
    const past: PastAnalysis = {
      when: '06/12',
      routine: 'Lavar: Shampoo (Lola) · Fixar: Gelatina (Widi)',
      product: 'Gelatina',
      hair_type: 'Ondulado 2C',
      tendency: 'tende a 3A',
      traits: ['fio médio'],
      scores: { definition: 7, frizz_control: 6, volume: 7, day2: 8 },
      summary: 'Ondas marcadas.',
      dry: 'Topo solto.',
      next_day: '',
      weather: '82% de umidade no seco',
    }
    const content = buildContent({ answers: cleanAnswers({ heat: 'stopped' }), images: [{ photo_id: ID, label: 'Seco · Frente · 06/12', data: 'AAAA' }] }, [past]) as { type: string; text?: string }[]
    expect(content[0].text).toContain('Calor (secador, escova, chapinha): Usava quase todo dia, parei')
    expect(content[0].text).toContain('- 06/12 (rotina: Lavar: Shampoo (Lola) · Fixar: Gelatina (Widi)), 82% de umidade no seco: Ondulado 2C, tende a 3A')
    expect(content[0].text).toContain('Seco: Topo solto.')
    expect(content[1]).toEqual({ type: 'text', text: 'Seco · Frente · 06/12:' })
    expect(content[2]).toMatchObject({ type: 'image' })
  })
})

describe('parseResult', () => {
  const turn = (obj: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }] })
  it('limpa e corta as listas', () => {
    const r = parseResult(
      turn({
        hair_type: ' Ondulado 2C ',
        tendency: 'tende a 3A',
        evolution: '',
        traits: ['a', 'b', 'c', 'd', 'e'],
        summary: 's',
        zones: { nape: 'enrola', sides: '', top: 'solto', front: 'frizz' },
        behavior: ['x'],
        history: 'h',
        routine: 'r',
        consider: ['1', '2', '3', '4', '5', '6'],
        avoid: ['navalha'],
        styles: [{ name: 'Shag', why: 'tira peso', search: 'shag ondulado' }, { name: '', why: 'x', search: 'y' }],
      }),
    )
    expect(r.hair_type).toBe('Ondulado 2C')
    expect(r.traits).toHaveLength(4)
    expect(r.consider).toHaveLength(5)
    expect(r.zones.sides).toBe('')
    expect(r.styles).toEqual([{ name: 'Shag', why: 'tira peso', search: 'shag ondulado' }])
  })
  it('recusa, sem tipo ou json quebrado viram erro', () => {
    expect(() => parseResult({ stop_reason: 'refusal', content: [] })).toThrow('refused')
    expect(() => parseResult(turn({ hair_type: '' }))).toThrow(ReportError)
    expect(() => parseResult({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{' }] })).toThrow(ReportError)
  })
})

// ---------- fotos ----------

let n = 0
const photo = (angle: Photo['angle']): Photo => ({ id: `p${++n}`, stage_id: 's', angle, storage_path: `x/${n}.jpg`, mime_type: 'image/jpeg', created_at: '' })
function fin(id: string, start: string, moments: Partial<Record<StageType, Photo['angle'][]>>): Finalization {
  const m: Finalization['moments'] = {}
  for (const [t, angles] of Object.entries(moments) as [StageType, Photo['angle'][]][])
    m[t] = { id: `${id}-${t}`, stage_type: t, photos: angles.map(photo) } as unknown as Stage
  return { id, experimentId: 'e', moments: m, start, end: start }
}
const scored = (day2: number | null) => ({ result: { scores: { definition: 7, frizz_control: 6, volume: 7, day2 } } }) as never

describe('pickPhotos', () => {
  it('todos os ângulos do melhor dia 2 recente e frente e costas do seco da última', () => {
    const a = fin('a', '2026-12-01T10:00:00Z', { next_day: ['front', 'left', 'back', 'right'], dry: ['front'] })
    const b = fin('b', '2026-12-05T10:00:00Z', { next_day: ['front', 'back'], dry: ['front', 'left', 'back'] })
    const c = fin('c', '2026-12-07T10:00:00Z', { dry: ['front', 'back', 'left'] })
    const out = pickPhotos([a, b, c], new Map([['a', scored(9)], ['b', scored(8)], ['c', scored(null)]]))
    expect(out.map((p) => p.label)).toEqual([
      'Dia seguinte · Frente · 01/12',
      'Dia seguinte · Esquerdo · 01/12',
      'Dia seguinte · Costas · 01/12',
      'Dia seguinte · Direito · 01/12',
      'Seco · Frente · 07/12',
      'Seco · Costas · 07/12',
    ])
  })
  it('só considera as analisadas; sem dia 2 usa o seco da última, sem repetir', () => {
    const a = fin('a', '2026-12-01T10:00:00Z', { next_day: ['front'] })
    const c = fin('c', '2026-12-07T10:00:00Z', { dry: ['front', 'back'], wet: ['front'] })
    const out = pickPhotos([a, c], new Map([['c', scored(null)]]))
    expect(out.map((p) => p.label)).toEqual(['Seco · Frente · 07/12', 'Seco · Costas · 07/12', 'Molhado · Frente · 07/12'])
    expect(pickPhotos([a], new Map())).toEqual([])
  })
})

describe('progressOf', () => {
  it('primeira: de 10; depois: de 5 desde a última', () => {
    expect(progressOf({ analyzed: 9, since_last: 9, last_at: null, min: 10, every: 5, ready: false })).toEqual({ done: 9, total: 10, first: true })
    expect(progressOf({ analyzed: 14, since_last: 2, last_at: '2026-12-08', min: 10, every: 5, ready: false })).toEqual({ done: 2, total: 5, first: false })
  })
})
