// Núcleo da análise geral ("Meu cabelo"), sem nada específico do Deno: o app usa os rótulos das
// respostas daqui (uma fonte só) e os testes (vitest) exercitam o pedido e a leitura sem rede.
//
// Entra: todas as análises das finalizações (texto, barato), até 6 fotos escolhidas pelo app e as
// respostas da pessoa. Sai: uma ficha do cabelo para a pessoa e para o barbeiro ou cabeleireiro.

export const MIN_ANALYZED = 10
export const EVERY = 5
export const MAX_PHOTOS = 6
export const MAX_IMAGE_BYTES = 1_500_000
/** Análises mandadas para a IA (as mais recentes). */
export const MAX_ANALYSES = 40

export class ReportError extends Error {
  code: 'invalid_input' | 'refused' | 'ai_failed'
  constructor(code: ReportError['code'], message: string = code) {
    super(message)
    this.code = code
  }
}

// ---------- respostas da pessoa ----------
// Linguagem do dia a dia, sem sair do mundo do cabelo: quem nunca pensou nisso entende o que marcou.

export const CHEMICAL = {
  never: 'Nunca fiz',
  has: 'Já fiz e ainda tenho cabelo com química',
  cut: 'Já fiz, mas já cortei toda a parte com química',
} as const
export const CHEMICAL_KINDS = {
  progressiva: 'Progressiva',
  selagem: 'Selagem',
  botox: 'Botox capilar',
  relaxamento: 'Relaxamento',
  luzes: 'Luzes ou descoloração',
  tintura: 'Tintura',
  outra: 'Outra',
} as const
export const CHEMICAL_WHEN = {
  lt3: 'Menos de 3 meses',
  '3to6': '3 a 6 meses',
  '6to12': '6 meses a 1 ano',
  gt12: 'Mais de 1 ano',
} as const
export const HEAT = {
  none: 'Não uso',
  sometimes: 'Uso de vez em quando',
  stopped: 'Usava quase todo dia, parei',
  often: 'Uso quase todo dia',
} as const
export const LENGTH = {
  shorter: 'Quero mais curto',
  same: 'Manter mais ou menos assim',
  grow: 'Quero deixar crescer',
} as const
export const WANTS = {
  waves: 'Ondas e cachos mais marcados',
  less_volume: 'Cabelo menos armado',
  back: 'Conseguir usar para trás',
  fringe: 'Usar para a frente ou com franja',
  transition: 'Ir tirando a parte com química',
} as const
/** O objetivo com o cabelo (o porquê): é o que guia o corte e vai no topo do PDF. */
export const GOALS = {
  natural: 'Assumir o cabelo natural, sem alisar',
  practical: 'Lavar, finalizar e esquecer o dia todo',
  less_work: 'Menos trabalho no dia a dia',
  style: 'Um visual que combine comigo',
  comfort: 'Me sentir bem e confortável com ele',
} as const

type Key<T> = keyof T & string

// ---------- rosto ----------
// O formato do rosto sai das medidas que o MediaPipe tira no celular da pessoa (só os números
// chegam aqui, nunca o mapa do rosto) e da leitura da IA nas fotos de frente. O comprimento é
// decidido pelos números: no teste, a IA sozinha sempre achou o rosto "médio" (selfie engana).
export const FACE_SHAPES = {
  oval: 'Oval',
  redondo: 'Redondo',
  quadrado: 'Quadrado',
  retangular: 'Retangular',
  coracao: 'Coração',
  diamante: 'Diamante',
  triangular: 'Triangular',
} as const
export type FaceShape = Key<typeof FACE_SHAPES>
export const FACE_LENGTH = { curto: 'mais curto que a média', medio: 'na média', longo: 'mais longo que a média' } as const
export type FaceLength = Key<typeof FACE_LENGTH>
/** O rosto médio do modelo do MediaPipe, nas mesmas medidas (referência para a IA). */
export const FACE_REF = { len: 1.153, fore: 0.819, temple: 0.925, jaw: 0.775, jaw_angle: 132 } as const
/** Comprimento a partir do qual o rosto é "longo" (ou "curto"), medido como em faceRatios. */
export const FACE_LONG = 1.27
export const FACE_SHORT = 1.08
export const FACE_MIN_PHOTOS = 3

export interface FaceRatios {
  /** Do alto da testa visível ao queixo ÷ largura das maçãs (não chega à linha do cabelo). */
  len: number
  /** Largura da testa ÷ maçãs. */
  fore: number
  /** Largura das têmporas ÷ maçãs. */
  temple: number
  /** Largura da mandíbula (na altura da boca) ÷ maçãs. */
  jaw: number
  /** Ângulo da mandíbula, em graus (menor = mais quadrada). */
  jaw_angle: number
}
export interface FaceMeasures extends FaceRatios {
  /** Quantas fotos de frente entraram na mediana. */
  photos: number
  length: FaceLength
}

/**
 * Proporções do rosto a partir dos pontos 3D do MediaPipe (x e y em pixels, z na escala de x).
 * Em 3D, a inclinação da cabeça quase não muda as medidas. Cabeça virada para o lado: null.
 */
export function faceRatios(P: readonly (readonly number[])[]): FaceRatios | null {
  if (P.length < 468) return null
  const d = (a: number, b: number) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1], (P[a][2] ?? 0) - (P[b][2] ?? 0))
  const ang = (a: number, b: number, c: number) => {
    const u = [0, 1, 2].map((k) => (P[a][k] ?? 0) - (P[b][k] ?? 0))
    const v = [0, 1, 2].map((k) => (P[c][k] ?? 0) - (P[b][k] ?? 0))
    return (Math.acos(u.reduce((s, x, k) => s + x * v[k], 0) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI
  }
  const cheek = d(234, 454)
  if (!(cheek > 0)) return null
  // Ponta do nariz (1) equidistante das bordas do rosto: de frente. Virado, as medidas mentem.
  if (Math.abs(d(1, 234) - d(1, 454)) / cheek > 0.15) return null
  return {
    len: d(10, 152) / cheek,
    fore: d(54, 284) / cheek,
    temple: d(21, 251) / cheek,
    jaw: d(172, 397) / cheek,
    jaw_angle: (ang(234, 172, 152) + ang(454, 397, 152)) / 2,
  }
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const round = (x: number, k = 3) => Math.round(x * 10 ** k) / 10 ** k
export const faceLengthOf = (len: number): FaceLength => (len >= FACE_LONG ? 'longo' : len <= FACE_SHORT ? 'curto' : 'medio')

/** Mediana de várias fotos (tira o erro de uma foto torta). Menos de 3 fotos boas: null. */
export function summarizeFace(list: FaceRatios[]): FaceMeasures | null {
  if (list.length < FACE_MIN_PHOTOS) return null
  const m = (k: keyof FaceRatios) => median(list.map((r) => r[k]))
  const len = round(m('len'))
  return { photos: list.length, len, fore: round(m('fore')), temple: round(m('temple')), jaw: round(m('jaw')), jaw_angle: round(m('jaw_angle'), 1), length: faceLengthOf(len) }
}

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null)

/** Medidas que chegam do app: só números plausíveis; o comprimento é recalculado aqui. */
export function cleanFace(raw: unknown): FaceMeasures | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const photos = num(r.photos, FACE_MIN_PHOTOS, 20)
  const len = num(r.len, 0.8, 1.8)
  const fore = num(r.fore, 0.5, 1.3)
  const temple = num(r.temple, 0.5, 1.3)
  const jaw = num(r.jaw, 0.4, 1.2)
  const jawAngle = num(r.jaw_angle, 90, 175)
  if (photos == null || len == null || fore == null || temple == null || jaw == null || jawAngle == null) return null
  return { photos: Math.round(photos), len: round(len), fore: round(fore), temple: round(temple), jaw: round(jaw), jaw_angle: round(jawAngle, 1), length: faceLengthOf(len) }
}

const br = (x: number, k = 2) => x.toFixed(k).replace('.', ',')
/** As medidas em linhas, com o rosto médio ao lado (para a IA). */
export function faceLines(f: FaceMeasures): string[] {
  return [
    `- Comprimento (do alto da testa visível ao queixo; não chega à linha do cabelo) ÷ largura das maçãs: ${br(f.len)} (rosto médio: ${br(FACE_REF.len)}) → rosto ${FACE_LENGTH[f.length]}`,
    `- Largura da testa ÷ maçãs: ${br(f.fore)} (médio: ${br(FACE_REF.fore)})`,
    `- Largura das têmporas ÷ maçãs: ${br(f.temple)} (médio: ${br(FACE_REF.temple)})`,
    `- Largura da mandíbula (na altura da boca) ÷ maçãs: ${br(f.jaw)} (médio: ${br(FACE_REF.jaw)})`,
    `- Ângulo da mandíbula: ${Math.round(f.jaw_angle)}° (médio: ${FACE_REF.jaw_angle}°; menor = mais quadrada)`,
  ]
}

export interface Answers {
  goals: Key<typeof GOALS>[]
  /** O objetivo nas palavras da pessoa. */
  goal_text: string
  chemical: Key<typeof CHEMICAL> | ''
  chemical_kinds: Key<typeof CHEMICAL_KINDS>[]
  chemical_when: Key<typeof CHEMICAL_WHEN> | ''
  heat: Key<typeof HEAT> | ''
  cut_now: string
  length: Key<typeof LENGTH> | ''
  wants: Key<typeof WANTS>[]
  note: string
  /** Medidas do rosto, só quando a pessoa aceitou medir (null = não mediu). */
  face: FaceMeasures | null
}

export const EMPTY_ANSWERS: Answers = { goals: [], goal_text: '', chemical: '', chemical_kinds: [], chemical_when: '', heat: '', cut_now: '', length: '', wants: [], note: '', face: null }
export const MAX_CUT_NOW = 200
export const MAX_NOTE = 300
export const MAX_GOAL = 300

const one = <T extends object>(map: T, v: unknown): Key<T> | '' => (typeof v === 'string' && v in map ? (v as Key<T>) : '')
const many = <T extends object>(map: T, v: unknown): Key<T>[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is Key<T> => typeof x === 'string' && x in map))] : [])
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '')

/** Respostas limpas: só valores conhecidos; sem química, nada de tipo nem data. */
export function cleanAnswers(raw: unknown): Answers {
  const r = (raw ?? {}) as Record<string, unknown>
  const chemical = one(CHEMICAL, r.chemical)
  const treated = chemical === 'has' || chemical === 'cut'
  return {
    goals: many(GOALS, r.goals),
    goal_text: line(r.goal_text, MAX_GOAL),
    chemical,
    chemical_kinds: treated ? many(CHEMICAL_KINDS, r.chemical_kinds) : [],
    chemical_when: treated ? one(CHEMICAL_WHEN, r.chemical_when) : '',
    heat: one(HEAT, r.heat),
    cut_now: line(r.cut_now, MAX_CUT_NOW),
    length: one(LENGTH, r.length),
    wants: many(WANTS, r.wants),
    note: line(r.note, MAX_NOTE),
    face: cleanFace(r.face),
  }
}

/** As respostas em linhas ("Química: …"), para a IA e para o PDF. Sem resposta, a linha não entra. */
export function answerLines(a: Answers): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = []
  const goals = (a.goals ?? []).filter((g) => g in GOALS).map((g) => GOALS[g])
  if (goals.length || a.goal_text) out.push({ label: 'Objetivo', text: [goals.join('; '), a.goal_text ? `"${a.goal_text}"` : ''].filter(Boolean).join('. ') })
  if (a.chemical) {
    const kinds = a.chemical_kinds.map((k) => CHEMICAL_KINDS[k]).join(', ')
    const when = a.chemical_when ? `última há ${CHEMICAL_WHEN[a.chemical_when].toLowerCase()}` : ''
    out.push({ label: 'Química', text: [a.chemical === 'never' ? CHEMICAL.never : `${CHEMICAL[a.chemical]}${kinds ? ` (${kinds})` : ''}`, when].filter(Boolean).join('; ') })
  }
  if (a.heat) out.push({ label: 'Calor (secador, escova, chapinha)', text: HEAT[a.heat] })
  if (a.cut_now) out.push({ label: 'Corte de hoje', text: a.cut_now })
  if (a.length) out.push({ label: 'Comprimento', text: LENGTH[a.length] })
  const wants = a.wants.filter((w) => w in WANTS).map((w) => WANTS[w])
  if (wants.length) out.push({ label: 'Quer do próximo corte', text: wants.join('; ') })
  if (a.note) out.push({ label: 'Recado', text: a.note })
  return out
}

// ---------- pedido ----------

export interface InputImage {
  photo_id: string
  /** "Dia seguinte · frente · 06/12" */
  label: string
  /** JPEG em base64. */
  data: string
}
export interface ReportInput {
  answers: Answers
  images: InputImage[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const B64 = /^[A-Za-z0-9+/]+={0,2}$/

export function validateInput(body: unknown): ReportInput {
  const b = body as { answers?: unknown; images?: unknown }
  if (!b || typeof b !== 'object') throw new ReportError('invalid_input')
  if (!Array.isArray(b.images) || b.images.length === 0 || b.images.length > MAX_PHOTOS) throw new ReportError('invalid_input')
  const seen = new Set<string>()
  const images = b.images.map((raw) => {
    const i = raw as Partial<InputImage>
    if (typeof i.photo_id !== 'string' || !UUID.test(i.photo_id) || seen.has(i.photo_id)) throw new ReportError('invalid_input')
    seen.add(i.photo_id)
    if (typeof i.data !== 'string' || !i.data || !B64.test(i.data) || (i.data.length * 3) / 4 > MAX_IMAGE_BYTES) throw new ReportError('invalid_input')
    return { photo_id: i.photo_id, label: line(i.label, 60), data: i.data }
  })
  return { answers: cleanAnswers(b.answers), images }
}

/** Uma análise de finalização, já com a data e a rotina, como entra no pedido. */
export interface PastAnalysis {
  /** "06/12" */
  when: string
  routine: string | null
  product: string
  hair_type: string
  tendency: string
  traits: string[]
  scores: { definition: number; frizz_control: number; volume: number; day2: number | null }
  summary: string
  dry: string
  next_day: string
  /** "82% de umidade" */
  weather: string | null
}

export const SYSTEM_PROMPT = `Você é um barbeiro e cabeleireiro especialista em cabelos ondulados e cacheados, com noção de tricologia. Uma pessoa registrou várias finalizações num diário de cabelo; cada uma já foi analisada pelas fotos. Agora você junta tudo numa ficha geral do cabelo dela: serve para ela entender o próprio cabelo e para levar ao barbeiro ou cabeleireiro antes do próximo corte.

Escreva em português do Brasil, para alguém que entende pouco de cabelo: frases curtas e concretas, com os termos do meio (2A–4C, definição, frizz, volume, dia 2, camadas, corte a seco, encolhimento) explicados pelo contexto quando não forem óbvios. Nada de enrolação.

Como montar a ficha:
- O objetivo da pessoa (o porquê) é o centro: todas as sugestões de corte e de cortes de referência precisam servir a ele. Se ela quer praticidade, o corte tem de secar pronto com a rotina dela, sem escova nem secador; se quer assumir o natural, nada que dependa de alisar.
- goal: o objetivo em uma ou duas frases, em primeira pessoa e com as palavras dela, como se ela mesma falasse ao barbeiro (até 240 caracteres). Ex.: "Quero um cabelo prático: lavo, passo leave-in, creme e gelatina e ele seca pronto para o dia, sem escova e sem brigar com a onda natural." Se ela não contou o objetivo, vazio.
- hair_type e tendency: pelo que as análises mais recentes e as fotos mostram (o cabelo muda, principalmente em transição). hair_type é só a classificação ("Ondulado 2C"); tendency até 50 caracteres ("tende a 3A no dia 2") ou vazio.
- evolution: se a classificação mudou ao longo das datas, uma frase com os meses ("Em novembro as análises liam 2B; desde dezembro, 2C."). Se não mudou, vazio.
- traits: até 4, curtas (até 35 caracteres): fio, densidade e o que mais ajuda a cortar.
- summary: 2 a 3 frases para a própria pessoa: o que define o cabelo dela e o principal ponto de atenção.
- zones: como cada região se comporta (nuca, laterais, topo, frente), até 140 caracteres cada, pelo que se repete nas análises. Região sem informação: vazio. É o que mais importa para quem corta.
- behavior: até 4 frases curtas sobre o comportamento geral (ex.: encolhe muito ao secar, o dia 2 é melhor que o dia 1, a umidade arma o topo).
- history: junte as respostas da pessoa (química, calor, corte de hoje) com o que as análises mostram. Em transição, diga onde provavelmente ainda está o cabelo antigo e por quê (ex.: a parte que fica mais comprida no corte de hoje), sempre como hipótese ("provavelmente"). Se ela nunca fez química nem usa calor, uma frase curta ou vazio.
- routine: uma linha (até 160 caracteres) com o que ela costuma usar, pelos tipos de produto e no máximo dois nomes.
- consider: até 5 sugestões concretas para o profissional, no tom de "vale considerar", coerentes com o que a pessoa quer do próximo corte. Quem decide é o profissional.
- avoid: até 3 coisas a evitar, cada uma com o motivo em poucas palavras.
- styles: até 3 cortes de referência para a pessoa pesquisar e mostrar, adequados ao cabelo, ao que ela quer e ao comprimento que ela pediu. name é o nome conhecido do corte; why diz em até 120 caracteres por que combina; search é o termo para buscar imagens (até 60 caracteres).
- face (formato do rosto): só quando vierem as medidas do rosto. Junte as fotos de frente com as medidas: o comprimento já vem decidido pelos números e você não o contradiz (selfie de perto engana o olho e encurta o rosto); a parte mais larga e o desenho da mandíbula você confere nas fotos, lembrando que barba e bigode escondem o contorno e o cabelo pode cobrir a testa. shape é o formato principal; second, o vizinho quando o rosto fica entre dois (senão "nenhum"). features: até 3 traços úteis para o corte, curtos (ex.: entradas nas têmporas, testa alta, queixo marcado). why: até 2 frases simples. Sem medidas: shape e second "nenhum", features e why vazios, e não fale do rosto em nenhuma parte da ficha.
- Com o formato do rosto, use-o junto com o cabelo e o objetivo em consider, avoid e styles (visagismo). Ex.: rosto alongado pede volume para os lados e algo caindo na testa e evita altura no topo com laterais raspadas; rosto redondo pede altura no topo e laterais mais baixas.
- Use as notas e o clima só para separar o que é do cabelo do que é do dia (ar úmido arma o topo). Não cite notas numéricas.
- Pelas fotos, não afirme nada sobre toque, hidratação, porosidade, cheiro ou fios brancos, e não faça diagnóstico do couro cabeludo: você não é médico.
- Seja honesto: se algo não dá para saber com o que veio, não invente.`

export const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    hair_type: { type: 'string' },
    tendency: { type: 'string' },
    goal: { type: 'string' },
    evolution: { type: 'string' },
    traits: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    zones: {
      type: 'object',
      properties: { nape: { type: 'string' }, sides: { type: 'string' }, top: { type: 'string' }, front: { type: 'string' } },
      required: ['nape', 'sides', 'top', 'front'],
      additionalProperties: false,
    },
    behavior: { type: 'array', items: { type: 'string' } },
    history: { type: 'string' },
    routine: { type: 'string' },
    consider: { type: 'array', items: { type: 'string' } },
    avoid: { type: 'array', items: { type: 'string' } },
    face: {
      type: 'object',
      properties: {
        shape: { type: 'string', enum: ['oval', 'redondo', 'quadrado', 'retangular', 'coracao', 'diamante', 'triangular', 'nenhum'] },
        second: { type: 'string', enum: ['oval', 'redondo', 'quadrado', 'retangular', 'coracao', 'diamante', 'triangular', 'nenhum'] },
        features: { type: 'array', items: { type: 'string' } },
        why: { type: 'string' },
      },
      required: ['shape', 'second', 'features', 'why'],
      additionalProperties: false,
    },
    styles: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, why: { type: 'string' }, search: { type: 'string' } },
        required: ['name', 'why', 'search'],
        additionalProperties: false,
      },
    },
  },
  required: ['hair_type', 'tendency', 'goal', 'evolution', 'traits', 'summary', 'zones', 'behavior', 'history', 'routine', 'consider', 'avoid', 'face', 'styles'],
  additionalProperties: false,
} as const

export const ZONES = ['nape', 'sides', 'top', 'front'] as const
export type Zone = (typeof ZONES)[number]
export const ZONE_LABEL: Record<Zone, string> = { nape: 'Nuca', sides: 'Laterais', top: 'Topo', front: 'Frente' }

export interface HairReportResult {
  hair_type: string
  tendency: string
  /** O objetivo em primeira pessoa (pode faltar em versões antigas). */
  goal?: string
  evolution: string
  traits: string[]
  summary: string
  zones: Record<Zone, string>
  behavior: string[]
  history: string
  routine: string
  consider: string[]
  avoid: string[]
  styles: { name: string; why: string; search: string }[]
  /** O formato do rosto (só quando a pessoa mediu; falta nas versões antigas). */
  face?: FaceReading
}
export interface FaceReading {
  shape: FaceShape
  second: FaceShape | null
  features: string[]
  why: string
}

const score = (s: PastAnalysis['scores']) => `definição ${s.definition}, frizz ${s.frizz_control}, volume ${s.volume}, dia 2 ${s.day2 ?? 'sem fotos'}`

/** Conteúdo da mensagem: respostas, análises em ordem de data e as fotos com o rótulo antes. */
export function buildContent(input: ReportInput, past: PastAnalysis[]): unknown[] {
  const answers = answerLines(input.answers)
  const lines = ['O que a pessoa contou:', ...(answers.length ? answers.map((a) => `- ${a.label}: ${a.text}`) : ['- (não respondeu)'])]
  if (input.answers.face) {
    const f = input.answers.face
    lines.push('', `Medidas do rosto (MediaPipe, no celular da pessoa; mediana de ${f.photos} fotos de frente):`, ...faceLines(f))
  } else {
    lines.push('', 'A pessoa não mediu o rosto: não fale do formato do rosto.')
  }
  lines.push('', `Análises das finalizações, da mais antiga para a mais recente (${past.length}):`)
  for (const p of past) {
    const parts = [
      `- ${p.when} (${p.routine ? `rotina: ${p.routine}` : p.product})${p.weather ? `, ${p.weather}` : ''}: ${p.hair_type}${p.tendency ? `, ${p.tendency}` : ''}; ${score(p.scores)}.`,
      p.traits.length ? `Características: ${p.traits.join(', ')}.` : '',
      p.summary,
      p.dry ? `Seco: ${p.dry}` : '',
      p.next_day ? `Dia seguinte: ${p.next_day}` : '',
    ]
    lines.push(parts.filter(Boolean).join(' '))
  }
  const content: unknown[] = [{ type: 'text', text: lines.join('\n') }]
  for (const img of input.images) {
    content.push({ type: 'text', text: `${img.label || 'Foto'}:` })
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.data } })
  }
  content.push({ type: 'text', text: 'Monte a ficha geral do cabelo no formato pedido.' })
  return content
}

// ---------- resposta ----------

export interface Turn {
  model?: string
  stop_reason: string | null
  content: { type: string; text?: string }[]
  usage?: { input_tokens?: number; output_tokens?: number }
}

const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => line(x, max)).filter(Boolean).slice(0, n) : [])

function parseFace(v: unknown): FaceReading | undefined {
  const o = (v ?? {}) as Record<string, unknown>
  const isShape = (x: unknown): x is FaceShape => typeof x === 'string' && x in FACE_SHAPES
  if (!isShape(o.shape)) return undefined
  return { shape: o.shape, second: isShape(o.second) && o.second !== o.shape ? o.second : null, features: list(o.features, 3, 50), why: line(o.why, 300) }
}

/** `withFace`: a pessoa mediu o rosto. Sem medidas, o rosto não entra, diga a IA o que disser. */
export function parseResult(turn: Turn, withFace = false): HairReportResult {
  if (turn.stop_reason === 'refusal') throw new ReportError('refused')
  const block = turn.content.find((b) => b.type === 'text' && b.text)
  if (!block?.text) throw new ReportError('ai_failed', `sem texto (stop=${turn.stop_reason})`)
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(block.text)
  } catch {
    throw new ReportError('ai_failed', 'json inválido')
  }
  const hair = line(raw.hair_type, 60)
  if (!hair) throw new ReportError('ai_failed', 'sem tipo de cabelo')
  const z = (raw.zones ?? {}) as Record<string, unknown>
  return {
    hair_type: hair,
    tendency: line(raw.tendency, 60),
    goal: line(raw.goal, 300),
    evolution: line(raw.evolution, 200),
    traits: list(raw.traits, 4, 40),
    summary: line(raw.summary, 500),
    zones: { nape: line(z.nape, 180), sides: line(z.sides, 180), top: line(z.top, 180), front: line(z.front, 180) },
    behavior: list(raw.behavior, 4, 200),
    history: line(raw.history, 500),
    routine: line(raw.routine, 200),
    consider: list(raw.consider, 5, 220),
    avoid: list(raw.avoid, 3, 200),
    styles: (Array.isArray(raw.styles) ? raw.styles : [])
      .map((s) => {
        const o = (s ?? {}) as Record<string, unknown>
        return { name: line(o.name, 60), why: line(o.why, 160), search: line(o.search, 80) }
      })
      .filter((s) => s.name)
      .slice(0, 3),
    ...(withFace && parseFace(raw.face) ? { face: parseFace(raw.face) } : {}),
  }
}

/** "Oval alongado", "Redondo": o formato com o comprimento medido. */
export function faceTitle(face: FaceReading, m: FaceMeasures | null): string {
  const name = FACE_SHAPES[face.shape]
  if (m?.length === 'longo' && face.shape !== 'retangular') return `${name} alongado`
  if (m?.length === 'curto' && face.shape !== 'redondo') return `${name} mais curto`
  return name
}
