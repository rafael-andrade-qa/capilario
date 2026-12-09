// Gera o PDF no próprio aparelho (jsPDF, carregado só quando usado). As fotos entram com o
// mesmo enquadramento do app (recorte 3:4). A4 em pé.
//
// Capa: o topo da primeira página é um banner com a identidade do app (é o que aparece na
// prévia do WhatsApp): marca, produto em destaque, uma etiqueta com data e momentos, a foto da
// embalagem à direita (para saber qual é o produto) e o endereço do app (também no rodapé). As fotos do rosto ficam
// na análise, logo abaixo. O conteúdo vem logo abaixo, dimensionado para caber.
import { coverCrop, type Crop } from './framing'

export interface PdfPhoto {
  label: string
  url: string
  crop?: Crop | null
  /** Embalagem: a foto inteira no quadro, sem cortar. */
  fit?: 'contain'
}

/** Capa (banner) do PDF. */
export interface Banner {
  /** Linha pequena acima do título: "FINALIZAÇÃO". */
  kicker: string
  /** Título grande (o produto). */
  title: string
  brand?: string | null
  /** Etiqueta: "20/11 · Molhado → Seco → Dia seguinte". */
  pill: string
  /** Embalagens à direita (até 3; no comparativo, A e B). Sem foto: cartão com `placeholder`. */
  heroes: { label: string; photo: PdfPhoto | null; placeholder?: string }[]
}

type RGB = [number, number, number]
const BRAND: RGB = [122, 75, 42]
const TAN: RGB = [212, 154, 106]
const INK: RGB = [33, 25, 20]
const LIGHT: RGB = [214, 200, 188]
const MUTED: RGB = [118, 103, 92]
const TEXT: RGB = [43, 33, 27]
const LINE: RGB = [231, 221, 212]
const PAGE_W = 210
const PAGE_H = 297
const MARGIN = 16
const BANNER_H = 70
/** Onde o conteúdo começa na primeira página (logo abaixo da capa). */
const CONTENT_Y = BANNER_H + 9
const BOTTOM = PAGE_H - 16

/** A fonte padrão do PDF não tem a seta →: troca por um sinal que ela tem. */
export const pdfSafe = (s: string) => s.replace(/\s*→\s*/g, ' › ')

/** Foto recortada (3:4) como JPEG em data URL; com cantos arredondados para a capa. */
async function prepared(p: PdfPhoto, o: { w?: number; radius?: number; bg?: string; card?: string; contain?: boolean } = {}): Promise<string | null> {
  const W = o.w ?? 600
  const H = (W * 4) / 3
  try {
    const res = await fetch(p.url)
    if (!res.ok) return null
    const bmp = await createImageBitmap(await res.blob())
    try {
      const c = p.crop ?? coverCrop(bmp.width, bmp.height)
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = o.bg ?? '#ffffff'
      ctx.fillRect(0, 0, W, H)
      if (o.radius) {
        ctx.beginPath()
        ctx.roundRect(0, 0, W, H, o.radius)
        ctx.clip()
      }
      if (o.card) {
        ctx.fillStyle = o.card
        ctx.fillRect(0, 0, W, H)
      }
      ctx.imageSmoothingQuality = 'high'
      if (o.contain || p.fit === 'contain') {
        // A embalagem inteira (sem cortar o rótulo), centralizada no quadro.
        const s = Math.min(W / bmp.width, H / bmp.height)
        const dw = bmp.width * s
        const dh = bmp.height * s
        ctx.drawImage(bmp, (W - dw) / 2, (H - dh) / 2, dw, dh)
      } else ctx.drawImage(bmp, c.x * bmp.width, c.y * bmp.height, c.w * bmp.width, c.h * bmp.height, 0, 0, W, H)
      return canvas.toDataURL('image/jpeg', 0.86)
    } finally {
      bmp.close()
    }
  } catch {
    return null
  }
}

/** Ícone do app (as ondas) para a capa. */
async function appIcon(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}icons/icon-192.png`)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise((resolve) => {
      const r = new FileReader()
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null)
      r.onerror = () => resolve(null)
      r.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

type JsPdf = typeof import('jspdf')
type Doc = import('jspdf').jsPDF

async function newDoc(): Promise<{ doc: Doc; lib: JsPdf }> {
  const lib = await import('jspdf')
  return { doc: new lib.jsPDF({ unit: 'mm', format: 'a4', compress: true }), lib }
}

const INK_HEX = '#211914'

/** Tudo o que a capa precisa, carregado em paralelo com as fotos do conteúdo. */
async function bannerAssets(b: Banner) {
  const [icon, heroes] = await Promise.all([
    appIcon(),
    Promise.all(b.heroes.slice(0, 3).map((h) => (h.photo ? prepared(h.photo, { w: 300, radius: 26, bg: INK_HEX, card: '#ffffff' }) : Promise.resolve(null)))),
  ])
  return { icon, heroes }
}

function drawBanner(doc: Doc, lib: JsPdf, b: Banner, a: { icon: string | null; heroes: (string | null)[] }) {
  doc.setFillColor(...INK)
  doc.rect(0, 0, PAGE_W, BANNER_H, 'F')
  // Círculos de fundo, discretos, nas cores da marca (presos dentro do banner).
  doc.saveGraphicsState()
  doc.rect(0, 0, PAGE_W, BANNER_H, null)
  doc.clip()
  doc.discardPath()
  doc.setGState(new lib.GState({ opacity: 0.45 }))
  doc.setFillColor(...BRAND)
  doc.circle(PAGE_W - 22, -4, 50, 'F')
  doc.setGState(new lib.GState({ opacity: 0.16 }))
  doc.setFillColor(...TAN)
  doc.circle(PAGE_W - 92, BANNER_H + 10, 30, 'F')
  doc.restoreGraphicsState()

  // Marca
  if (a.icon) doc.addImage(a.icon, 'PNG', MARGIN, 9, 9, 9)
  const bx = a.icon ? MARGIN + 12 : MARGIN
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...TAN)
  doc.text('CAPILÁRIO', bx, 13)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...LIGHT)
  doc.text('Diário do cabelo · finalizações lado a lado', bx, 17)

  // Fotos de destaque à direita
  const heroes = b.heroes.slice(0, 3)
  const n = heroes.length
  const hw = n >= 3 ? 25 : n === 2 ? 29 : 34
  const hh = (hw * 4) / 3
  const gap = 4
  const hx0 = PAGE_W - MARGIN - (n * hw + Math.max(0, n - 1) * gap)
  const hy = n >= 3 ? 14 : n === 2 ? 11 : 9
  heroes.forEach((h, i) => {
    const x = hx0 + i * (hw + gap)
    const img = a.heroes[i]
    if (img) doc.addImage(img, 'JPEG', x, hy, hw, hh, undefined, 'FAST')
    else {
      doc.setFillColor(58, 46, 38)
      doc.roundedRect(x, hy, hw, hh, 2.5, 2.5, 'F')
      if (h.placeholder) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8)
        doc.setTextColor(...LIGHT)
        const t = doc.splitTextToSize(h.placeholder, hw - 6) as string[]
        doc.text(t, x + hw / 2, hy + hh / 2 - ((t.length - 1) * 3.4) / 2, { align: 'center', baseline: 'middle' })
      }
    }
    if (h.label) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      doc.setTextColor(...LIGHT)
      doc.text(h.label, x + hw / 2, hy + hh + 4, { align: 'center' })
    }
  })

  // Texto: chamada, produto (até 3 linhas, diminui se precisar), marca e etiqueta
  const textW = (n ? hx0 : PAGE_W - MARGIN) - MARGIN - 8
  let y = 27
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...TAN)
  doc.setCharSpace(0.5)
  doc.text(b.kicker.toUpperCase(), MARGIN, y)
  doc.setCharSpace(0)
  let size = 18
  let lines: string[] = []
  for (; size >= 13; size -= 1.5) {
    doc.setFontSize(size)
    lines = doc.splitTextToSize(b.title, textW) as string[]
    if (lines.length <= 2) break
  }
  lines = lines.slice(0, 3)
  const lh = size * 0.42
  y += 3 + lh
  doc.setTextColor(255, 255, 255)
  doc.text(lines, MARGIN, y, { lineHeightFactor: 1.15 })
  y += (lines.length - 1) * lh * 1.15
  if (b.brand) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.setTextColor(...TAN)
    y += 6
    doc.text(b.brand, MARGIN, y)
  }
  // Etiqueta
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  const pillText = (doc.splitTextToSize(pdfSafe(b.pill), textW - 8) as string[])[0]
  const pw = doc.getTextWidth(pillText) + 8
  const py = Math.max(y + 4, BANNER_H - 13)
  doc.setDrawColor(...TAN)
  doc.setLineWidth(0.35)
  doc.roundedRect(MARGIN, py, pw, 7, 3.5, 3.5, 'S')
  doc.setTextColor(255, 255, 255)
  doc.text(pillText, MARGIN + 4, py + 4.8)

  // Propaganda do app
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(...LIGHT)
  siteLink(doc, `Feito com o Capilário · ${SITE}`, PAGE_W - MARGIN, BANNER_H - 7.5)
}

/** Endereço do app (fixo: o PDF nunca leva o endereço de teste). Clicável no PDF. */
export const SITE = 'capilario.com.br'

/** Texto alinhado à direita em (x, y), com o link do app por cima. */
function siteLink(doc: Doc, text: string, x: number, y: number) {
  doc.text(text, x, y, { align: 'right' })
  const w = doc.getTextWidth(text)
  doc.link(x - w, y - 3, w, 4, { url: `https://${SITE}` })
}

function photoBox(doc: Doc, img: string | null, x: number, y: number, w: number, label: string) {
  const h = (w * 4) / 3
  if (img) doc.addImage(img, 'JPEG', x, y, w, h, undefined, 'FAST')
  else {
    doc.setFillColor(243, 231, 220)
    doc.rect(x, y, w, h, 'F')
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text('Foto indisponível', x + w / 2, y + h / 2, { align: 'center' })
  }
  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.3)
  doc.rect(x, y, w, h)
  if (label) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...TEXT)
    doc.text(label, x + w / 2, y + h + 5, { align: 'center' })
  }
  return y + h + (label ? 9 : 3)
}

function footers(doc: Doc) {
  const total = doc.getNumberOfPages()
  const d = new Date()
  const today = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text(`Gerado pelo Capilário em ${today}${total > 1 ? ` · ${i}/${total}` : ''}`, MARGIN, PAGE_H - 9)
    siteLink(doc, SITE, PAGE_W - MARGIN, PAGE_H - 9)
  }
}

/**
 * Bloco de texto no fim do PDF: título em negrito numa linha e, embaixo, o texto ou uma tabela
 * (a rotina: Etapa | Produto | Marca). Na tabela, a primeira coluna sai em cinza, como rótulo.
 */
export interface PdfNote {
  title?: string
  text?: string
  /** Cabeçalho da tabela (opcional). */
  head?: string[]
  /** Linhas da tabela, todas com o mesmo número de colunas (2 ou 3). */
  rows?: string[][]
}

interface WrappedNote {
  title?: string
  lines: string[]
  head?: string[]
  widths: number[]
  rows: string[][][]
}

const NOTE_W = PAGE_W - 2 * MARGIN
const LABEL_W = 28
const LAST_W = 52
const LINE_H = 5
const TITLE_H = 6
const HEAD_H = 6
const NOTE_GAP = 5
const columnWidths = (cols: number) => (cols >= 3 ? [LABEL_W, NOTE_W - LABEL_W - LAST_W, LAST_W] : [LABEL_W, NOTE_W - LABEL_W])
const rowHeight = (r: string[][]) => Math.max(1, ...r.map((c) => c.length)) * LINE_H + 1
const noteHeight = (b: WrappedNote) =>
  (b.title ? TITLE_H : 0) + b.lines.length * LINE_H + (b.head ? HEAD_H : 0) + b.rows.reduce((s, r) => s + rowHeight(r), 0) + NOTE_GAP

/** Desenha os blocos a partir de y (topo); devolve o y final. */
function notesBlock(doc: Doc, blocks: WrappedNote[], y: number): number {
  y += 4
  const lines = (t: string[], x: number) => doc.text(t, x, y, { lineHeightFactor: 1.4 })
  for (const b of blocks) {
    if (b.title) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10)
      doc.setTextColor(...TEXT)
      doc.text(b.title, MARGIN, y)
      y += TITLE_H
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...TEXT)
    if (b.lines.length) {
      lines(b.lines, MARGIN)
      y += b.lines.length * LINE_H
    }
    const xs = b.widths.map((_, i) => MARGIN + b.widths.slice(0, i).reduce((s, w) => s + w, 0))
    if (b.head) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(...MUTED)
      b.head.forEach((h, i) => doc.text(h.toUpperCase(), xs[i], y, { charSpace: 0.3 }))
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.line(MARGIN, y + 2, MARGIN + NOTE_W, y + 2)
      y += HEAD_H
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
    }
    for (const r of b.rows) {
      r.forEach((cell, i) => {
        // Rótulo (1ª coluna) e célula vazia (traço) em cinza.
        doc.setTextColor(...(i === 0 || cell.join('') === '—' ? MUTED : TEXT))
        lines(cell, xs[i])
      })
      y += rowHeight(r)
    }
    y += NOTE_GAP
  }
  return y
}

function wrapNotes(doc: Doc, notes: PdfNote[]): { blocks: WrappedNote[]; height: number } {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  const blocks = notes.map((n) => {
    const widths = columnWidths(n.head?.length ?? n.rows?.[0]?.length ?? 2)
    return {
      title: n.title,
      lines: n.text ? (doc.splitTextToSize(n.text, NOTE_W) as string[]) : [],
      head: n.head,
      widths,
      rows: (n.rows ?? []).map((r) => r.map((cell, i) => (cell ? (doc.splitTextToSize(cell, widths[i] - 3) as string[]) : []))),
    }
  })
  return { blocks, height: blocks.reduce((s, b) => s + noteHeight(b), 0) }
}

/** Leitura da IA no PDF da finalização: tipo, características, as 4 notas, resumo e quem fez. */
export interface PdfReading {
  /** "Ondulado 2B · tende a 2C/3A" */
  title: string
  traits: string[]
  scores: { label: string; value: number | null }[]
  summary: string
  /** "Análise feita por IA em 22/11" */
  credit: string
}

const READING_GAP = 6

function wrapReading(doc: Doc, r: PdfReading): { summary: string[]; height: number } {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  const summary = r.summary ? (doc.splitTextToSize(r.summary, PAGE_W - 2 * MARGIN) as string[]) : []
  return { summary, height: 8 + 6 + (r.traits.length ? 5 : 0) + 11 + (summary.length ? summary.length * 5 + 1 : 0) + 6 }
}

/** Bloco "Leitura da IA"; devolve o y final. */
function readingBlock(doc: Doc, r: PdfReading, summary: string[], y: number): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...TEXT)
  doc.text('Leitura da IA', MARGIN, y + 4)
  y += 8
  doc.setFontSize(11)
  doc.setTextColor(...BRAND)
  doc.text(r.title, MARGIN, y + 4)
  y += 6
  if (r.traits.length) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text((doc.splitTextToSize(r.traits.join(' · '), PAGE_W - 2 * MARGIN) as string[])[0], MARGIN, y + 3.5)
    y += 5
  }
  const n = Math.max(1, r.scores.length)
  const colW = (PAGE_W - 2 * MARGIN - (n - 1) * READING_GAP) / n
  r.scores.forEach((s, i) => {
    const x = MARGIN + i * (colW + READING_GAP)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...MUTED)
    doc.text(s.label, x, y + 3.5)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...TEXT)
    doc.text(s.value == null ? '—' : `${s.value}/10`, x + colW, y + 3.5, { align: 'right' })
    doc.setFillColor(...LINE)
    doc.roundedRect(x, y + 5.5, colW, 2.2, 1.1, 1.1, 'F')
    if (s.value) {
      doc.setFillColor(...BRAND)
      doc.roundedRect(x, y + 5.5, Math.max(2.2, (colW * Math.min(10, s.value)) / 10), 2.2, 1.1, 1.1, 'F')
    }
  })
  y += 11
  if (summary.length) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...TEXT)
    doc.text(summary, MARGIN, y + 4)
    y += summary.length * 5 + 1
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  doc.text(r.credit, MARGIN, y + 3.5)
  return y + 6
}

/** PDF de um momento: capa, até 4 fotos em grade 2x2 e a observação (e a da IA, com rótulo). */
export async function momentPdf(opts: { banner: Banner; photos: PdfPhoto[]; notes?: PdfNote[] }): Promise<Blob> {
  const [{ doc, lib }, assets, images] = await Promise.all([newDoc(), bannerAssets(opts.banner), Promise.all(opts.photos.map((p) => prepared(p)))])
  drawBanner(doc, lib, opts.banner, assets)
  const notes = wrapNotes(doc, opts.notes ?? [])
  const rows = Math.ceil(opts.photos.length / 2) || 1
  const room = BOTTOM - CONTENT_Y - Math.min(notes.height, 50)
  const w = Math.max(40, Math.min(80, ((room / rows - 11) * 3) / 4))
  const gap = 10
  const x0 = (PAGE_W - (2 * w + gap)) / 2
  let y = CONTENT_Y
  let rowBottom = y
  opts.photos.forEach((p, i) => {
    const col = i % 2
    if (col === 0 && i > 0) y = rowBottom + 2
    rowBottom = photoBox(doc, images[i], x0 + col * (w + gap), y, w, p.label)
  })
  y = rowBottom + 2
  if (notes.blocks.length) {
    if (y + notes.height > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    notesBlock(doc, notes.blocks, y)
  }
  footers(doc)
  return doc.output('blob')
}

/**
 * PDF da finalização inteira: capa, uma coluna por momento (molhado → seco → dia seguinte) e uma
 * linha por ângulo, para ler da esquerda para a direita; as observações no fim.
 * O tamanho das fotos se ajusta para tudo caber numa página.
 */
export async function finalizationPdf(opts: {
  banner: Banner
  /** Subtítulo em linhas curtas (horário; umidade), para não invadir a coluna do lado. */
  columns: { title: string; subtitle: string[] }[]
  rows: { label: string; cells: (PdfPhoto | null)[] }[]
  notes: PdfNote[]
  reading?: PdfReading
}): Promise<Blob> {
  const flat = opts.rows.flatMap((r) => r.cells)
  const [{ doc, lib }, assets, images] = await Promise.all([
    newDoc(),
    bannerAssets(opts.banner),
    Promise.all(flat.map((p) => (p ? prepared(p) : Promise.resolve(null)))),
  ])
  drawBanner(doc, lib, opts.banner, assets)
  const n = Math.max(1, opts.columns.length)
  const labelW = 17
  const gap = 4
  const rowGap = 3
  const headH = 9 + 4 * Math.max(1, ...opts.columns.map((c) => c.subtitle.length))
  let y = CONTENT_Y - 2
  // Leitura da IA e observações no fim: reserva o espaço delas para caber tudo numa página (até um limite).
  const notes = wrapNotes(doc, opts.notes)
  const reading = opts.reading ? wrapReading(doc, opts.reading) : null
  const room = BOTTOM - y - headH - Math.min(notes.height + (reading ? reading.height + 3 : 0), reading ? 80 : 50)
  const byHeight = ((room / Math.max(1, opts.rows.length) - rowGap) * 3) / 4
  const byWidth = (PAGE_W - 2 * MARGIN - labelW - (n - 1) * gap) / n
  const w = Math.max(28, Math.min(48, byHeight, byWidth))
  const h = (w * 4) / 3
  const x0 = (PAGE_W - (labelW + n * w + (n - 1) * gap)) / 2 + labelW
  const colX = (i: number) => x0 + i * (w + gap)

  opts.columns.forEach((c, i) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(...TEXT)
    doc.text(c.title, colX(i) + w / 2, y + 4, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...MUTED)
    c.subtitle.forEach((line, li) => doc.text(line, colX(i) + w / 2, y + 9 + li * 4, { align: 'center' }))
  })
  y += headH

  opts.rows.forEach((r, ri) => {
    if (y + h > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...TEXT)
    doc.text(r.label, x0 - 3, y + h / 2, { align: 'right', baseline: 'middle' })
    r.cells.forEach((cell, ci) => {
      const img = images[ri * n + ci]
      const x = colX(ci)
      if (img) doc.addImage(img, 'JPEG', x, y, w, h, undefined, 'FAST')
      else {
        doc.setFillColor(246, 240, 234)
        doc.rect(x, y, w, h, 'F')
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        doc.setTextColor(...MUTED)
        doc.text(cell ? 'Foto indisponível' : 'Sem foto', x + w / 2, y + h / 2, { align: 'center', baseline: 'middle' })
      }
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.rect(x, y, w, h)
    })
    y += h + rowGap
  })

  if (opts.reading && reading) {
    y += 3
    if (y + reading.height > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    y = readingBlock(doc, opts.reading, reading.summary, y)
  }

  if (notes.blocks.length) {
    y += 3
    if (y + notes.height - 3 > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    notesBlock(doc, notes.blocks, y)
  }
  footers(doc)
  return doc.output('blob')
}

export interface CompareSide {
  title: string
  subtitle: string
}

/** PDF do comparativo: capa, A à esquerda, B à direita, um ângulo por linha. */
export async function comparePdf(opts: {
  banner: Banner
  a: CompareSide
  b: CompareSide
  rows: { label: string; a: PdfPhoto; b: PdfPhoto }[]
  /** O que mudou entre as duas finalizações, no fim. */
  notes?: PdfNote[]
}): Promise<Blob> {
  const flat = opts.rows.flatMap((r) => [r.a, r.b])
  const [{ doc, lib }, assets, images] = await Promise.all([newDoc(), bannerAssets(opts.banner), Promise.all(flat.map((p) => prepared(p)))])
  drawBanner(doc, lib, opts.banner, assets)
  const gap = 10
  const sidesH = 14
  // Duas linhas na primeira página (abaixo da capa); nas outras, a mesma medida.
  const w = Math.max(40, Math.min(72, (((BOTTOM - CONTENT_Y - sidesH - 4) / 2 - 11) * 3) / 4))
  const h = (w * 4) / 3
  const xA = (PAGE_W - (2 * w + gap)) / 2
  const xB = xA + w + gap

  const sides = (y: number) => {
    for (const [side, x, letter] of [
      [opts.a, xA, 'A'],
      [opts.b, xB, 'B'],
    ] as const) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      doc.setTextColor(...TEXT)
      const t = (doc.splitTextToSize(`${letter} · ${side.title}`, w) as string[]).slice(0, 2)
      doc.text(t, x, y)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(...MUTED)
      doc.text(side.subtitle, x, y + t.length * 4.6 + 0.5)
    }
    return y + sidesH
  }

  let y = sides(CONTENT_Y + 3)
  opts.rows.forEach((r, i) => {
    if (i > 0 && y + h + 9 > BOTTOM) {
      doc.addPage()
      y = sides(MARGIN + 4)
    }
    photoBox(doc, images[i * 2], xA, y, w, `${r.label} · A`)
    y = photoBox(doc, images[i * 2 + 1], xB, y, w, `${r.label} · B`) + 2
  })
  const notes = wrapNotes(doc, opts.notes ?? [])
  if (notes.blocks.length) {
    if (y + notes.height > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    notesBlock(doc, notes.blocks, y)
  }
  footers(doc)
  return doc.output('blob')
}

/** Um produto no PDF "Meus produtos". */
export interface PdfProduct {
  name: string
  /** "Widi Care · Creme de pentear" */
  sub: string
  /** "em 3 finalizações" */
  used: string
  pack: PdfPhoto | null
  /** Sem foto da embalagem: o que vai escrito no quadro (o tipo). */
  placeholder: string
  /** Como fica com ele: até 2 fotos de finalizações (rótulo = a data). */
  finals: PdfPhoto[]
}

const SAND: RGB = [246, 240, 234]

/** Recado da pessoa, num quadro bege; devolve o y final. */
function quoteBlock(doc: Doc, text: string, y: number): number {
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(10.5)
  const lines = doc.splitTextToSize(`“${text}”`, NOTE_W - 10) as string[]
  const h = lines.length * 5 + 6
  doc.setFillColor(...SAND)
  doc.roundedRect(MARGIN, y, NOTE_W, h, 2.5, 2.5, 'F')
  doc.setTextColor(...TEXT)
  doc.text(lines, MARGIN + 5, y + 6.6, { lineHeightFactor: 1.4 })
  doc.setFont('helvetica', 'normal')
  return y + h + 4
}

/** Título de seção (etapa): rótulo pequeno na cor da marca e uma linha. */
function sectionTitle(doc: Doc, title: string, y: number): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...BRAND)
  doc.setCharSpace(0.4)
  doc.text(title.toUpperCase(), MARGIN, y + 4)
  doc.setCharSpace(0)
  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.3)
  doc.line(MARGIN, y + 6, PAGE_W - MARGIN, y + 6)
  return y + 8
}

/**
 * PDF "Meus produtos" (para o barbeiro ou cabeleireiro): capa, o recado, a rotina que a pessoa
 * mais usa e os produtos por etapa, cada um com a embalagem e, se pedir, como o cabelo fica com ele.
 */
export async function productsPdf(opts: {
  banner: Banner
  quote?: string | null
  routine?: PdfNote | null
  groups: { title: string; items: PdfProduct[] }[]
}): Promise<Blob> {
  const items = opts.groups.flatMap((g) => g.items)
  const [{ doc, lib }, assets, packs, finals] = await Promise.all([
    newDoc(),
    bannerAssets(opts.banner),
    Promise.all(items.map((p) => (p.pack ? prepared(p.pack, { w: 300, contain: true }) : Promise.resolve(null)))),
    Promise.all(items.map((p) => Promise.all(p.finals.slice(0, 2).map((f) => prepared(f, { w: 300 }))))),
  ])
  drawBanner(doc, lib, opts.banner, assets)
  let y = CONTENT_Y
  if (opts.quote) y = quoteBlock(doc, opts.quote, y)
  if (opts.routine) {
    const r = wrapNotes(doc, [opts.routine])
    y = notesBlock(doc, r.blocks, y - 4) - 2
  }
  const PW = 18
  const PH = (PW * 4) / 3
  const anyFinals = items.some((p) => p.finals.length)
  const rowH = PH + (anyFinals ? 8 : 5)
  let k = 0
  for (const g of opts.groups) {
    if (y + 8 + rowH > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    y = sectionTitle(doc, g.title, y) + 2
    for (const p of g.items) {
      const i = k++
      if (y + rowH > BOTTOM) {
        doc.addPage()
        y = MARGIN
      }
      // Embalagem
      const img = packs[i]
      if (img) doc.addImage(img, 'JPEG', MARGIN, y, PW, PH, undefined, 'FAST')
      else {
        doc.setFillColor(...SAND)
        doc.roundedRect(MARGIN, y, PW, PH, 2, 2, 'F')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(6.5)
        doc.setTextColor(...MUTED)
        const t = doc.splitTextToSize(p.placeholder, PW - 3) as string[]
        doc.text(t, MARGIN + PW / 2, y + PH / 2 - ((t.length - 1) * 2.6) / 2, { align: 'center', baseline: 'middle' })
      }
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.roundedRect(MARGIN, y, PW, PH, 2, 2, 'S')
      // Fotos das finalizações à direita
      const fs = p.finals.slice(0, 2)
      const fx0 = PAGE_W - MARGIN - fs.length * PW - Math.max(0, fs.length - 1) * 3
      fs.forEach((f, j) => {
        const x = fx0 + j * (PW + 3)
        const fi = finals[i][j]
        if (fi) doc.addImage(fi, 'JPEG', x, y, PW, PH, undefined, 'FAST')
        else {
          doc.setFillColor(...SAND)
          doc.rect(x, y, PW, PH, 'F')
        }
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7)
        doc.setTextColor(...MUTED)
        doc.text(f.label, x + PW / 2, y + PH + 3.5, { align: 'center' })
      })
      // Nome, marca e tipo, e em quantas finalizações entrou
      const tx = MARGIN + PW + 5
      const tw = (fs.length ? fx0 - 5 : PAGE_W - MARGIN) - tx
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      doc.setTextColor(...TEXT)
      const name = (doc.splitTextToSize(p.name, tw) as string[]).slice(0, 2)
      let ty = y + 6
      doc.text(name, tx, ty, { lineHeightFactor: 1.2 })
      ty += (name.length - 1) * 4.8 + 5.5
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(...MUTED)
      if (p.sub) {
        doc.text((doc.splitTextToSize(p.sub, tw) as string[])[0], tx, ty)
        ty += 4.8
      }
      doc.setFontSize(8.5)
      doc.text(p.used, tx, ty)
      y += rowH
    }
    y += 3
  }
  footers(doc)
  return doc.output('blob')
}

/** Um teste no PDF do plano. */
export interface PdfTest {
  title: string
  /** "Definir: Creme X (Widi)" */
  lines: string[]
  hint?: string | null
  /** "Feito em 26/11"; sem: a fazer. */
  done?: string | null
}

/** PDF do plano de testes: capa, o que fica igual, a lista (feitos marcados) e as regras. */
export async function testPlanPdf(opts: { banner: Banner; base?: string | null; tests: PdfTest[]; rules: { title: string; text: string }[] }): Promise<Blob> {
  const [{ doc, lib }, assets] = await Promise.all([newDoc(), bannerAssets(opts.banner)])
  drawBanner(doc, lib, opts.banner, assets)
  let y = CONTENT_Y
  if (opts.base) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    const lines = doc.splitTextToSize(`Sempre igual: ${opts.base}`, NOTE_W - 10) as string[]
    const h = lines.length * 4.6 + 5
    doc.setFillColor(...SAND)
    doc.roundedRect(MARGIN, y, NOTE_W, h, 2.5, 2.5, 'F')
    doc.setTextColor(...TEXT)
    doc.text(lines, MARGIN + 5, y + 5.8, { lineHeightFactor: 1.35 })
    y += h + 5
  }
  const tx = MARGIN + 9
  const tw = PAGE_W - MARGIN - tx - 28
  for (const t of opts.tests) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    const lines = t.lines.flatMap((l) => doc.splitTextToSize(pdfSafe(l), tw) as string[])
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    const hint = t.hint ? (doc.splitTextToSize(t.hint, tw) as string[]) : []
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    const title = doc.splitTextToSize(t.title, tw) as string[]
    const h = title.length * 4.6 + lines.length * 4.2 + hint.length * 3.8 + 3.6
    if (y + h > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    // Bolinha: cheia, com o visto, quando feito.
    const cx = MARGIN + 3
    const cy = y + 3.4
    doc.setLineWidth(0.4)
    doc.setDrawColor(...BRAND)
    if (t.done) {
      doc.setFillColor(...BRAND)
      doc.circle(cx, cy, 2.6, 'F')
      doc.setDrawColor(255, 255, 255)
      doc.setLineWidth(0.6)
      doc.line(cx - 1.2, cy, cx - 0.3, cy + 1)
      doc.line(cx - 0.3, cy + 1, cx + 1.4, cy - 1)
    } else doc.circle(cx, cy, 2.6, 'S')
    doc.setTextColor(...(t.done ? MUTED : TEXT))
    doc.text(title, tx, y + 4.6, { lineHeightFactor: 1.2 })
    if (t.done) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...MUTED)
      doc.text(t.done, PAGE_W - MARGIN, y + 4.6, { align: 'right' })
    }
    let ly = y + 4.4 + title.length * 4.6
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(...(t.done ? MUTED : TEXT))
    if (lines.length) {
      doc.text(lines, tx, ly, { lineHeightFactor: 1.35 })
      ly += lines.length * 4.2
    }
    if (hint.length) {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.5)
      doc.setTextColor(...MUTED)
      doc.text(hint, tx, ly, { lineHeightFactor: 1.35 })
    }
    y += h
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.3)
    doc.line(tx, y - 2, PAGE_W - MARGIN, y - 2)
    y += 1
  }
  // Regras, compactas: o título em negrito e o texto embaixo, em cinza.
  doc.setFontSize(8.5)
  const rules = opts.rules.map((r) => ({ title: r.title, text: doc.splitTextToSize(r.text, NOTE_W) as string[] }))
  const rulesH = 7 + rules.reduce((s, r) => s + 4.2 + r.text.length * 3.8 + 1.6, 0)
  if (rules.length) {
    y += 3
    if (y + rulesH > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
    y = sectionTitle(doc, 'Regras', y) + 1
    for (const r of rules) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.setTextColor(...TEXT)
      doc.text(r.title, MARGIN, y + 3)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...MUTED)
      doc.text(r.text, MARGIN, y + 7, { lineHeightFactor: 1.3 })
      y += 4.2 + r.text.length * 3.8 + 1.6
    }
  }
  footers(doc)
  return doc.output('blob')
}

/** Ficha do cabelo ("Meu cabelo") no PDF: o que o barbeiro ou cabeleireiro precisa antes do corte. */
export interface PdfHairReport {
  traits: string[]
  evolution: string
  zones: { label: string; text: string }[]
  behavior: string[]
  history: string
  /** Respostas da pessoa: [rótulo, texto]. */
  facts: string[][]
  /** O objetivo, em primeira pessoa (vai no topo, num quadro, como recado). */
  goal: string | null
  /** O que quer do corte (linha embaixo do objetivo). */
  wants: string | null
  /** Formato do rosto: título ("Oval alongado") e a explicação. */
  face?: { title: string; text: string } | null
  consider: string[]
  avoid: string[]
  styles: { name: string; why: string }[]
  routine: string
  photos: PdfPhoto[]
  credit: string
}

export async function hairReportPdf(opts: { banner: Banner; report: PdfHairReport }): Promise<Blob> {
  const r = opts.report
  const [{ doc, lib }, assets, photos] = await Promise.all([newDoc(), bannerAssets(opts.banner), Promise.all(r.photos.map((p) => prepared(p, { w: 360 })))])
  drawBanner(doc, lib, opts.banner, assets)
  let y = CONTENT_Y
  const room = (h: number) => {
    if (y + h > BOTTOM) {
      doc.addPage()
      y = MARGIN
    }
  }
  const para = (text: string, o: { size?: number; color?: RGB; style?: string; x?: number; w?: number; gap?: number } = {}) => {
    const size = o.size ?? 9.5
    doc.setFont('helvetica', o.style ?? 'normal')
    doc.setFontSize(size)
    const lines = doc.splitTextToSize(pdfSafe(text), o.w ?? NOTE_W) as string[]
    const lh = size * 0.42 * 1.3
    room(lines.length * lh + 1)
    doc.setTextColor(...(o.color ?? TEXT))
    doc.text(lines, o.x ?? MARGIN, y + size * 0.35, { lineHeightFactor: 1.3 })
    y += lines.length * lh + (o.gap ?? 1.5)
  }
  const bullets = (items: string[], color: RGB = BRAND) => {
    for (const t of items) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.5)
      const lines = doc.splitTextToSize(pdfSafe(t), NOTE_W - 6) as string[]
      const h = lines.length * 5 + 1
      room(h)
      doc.setFillColor(...color)
      doc.circle(MARGIN + 1.3, y + 2.3, 0.9, 'F')
      doc.setTextColor(...TEXT)
      doc.text(lines, MARGIN + 5, y + 3.3, { lineHeightFactor: 1.3 })
      y += h
    }
  }
  const section = (title: string, firstLine = 10) => {
    room(10 + firstLine)
    y = sectionTitle(doc, title, y) + 2
  }

  // O cabelo em poucas palavras
  if (r.traits.length) para(r.traits.join(' · '), { style: 'bold', size: 10 })
  if (r.evolution) para(r.evolution, { style: 'italic', color: MUTED, size: 9 })
  y += 2

  // O objetivo vem antes de tudo: é o que guia o corte.
  if (r.goal || r.wants) {
    section('Objetivo', 14)
    if (r.goal) y = quoteBlock(doc, r.goal, y)
    if (r.wants) para(`Para o corte: ${r.wants}`, { size: 9.5, color: MUTED, gap: 3 })
    y += 1
  }

  // Formato do rosto: o barbeiro corta para o rosto também.
  if (r.face) {
    section('Formato do rosto', 12)
    para(r.face.title, { style: 'bold', size: 11, gap: 1 })
    if (r.face.text) para(r.face.text, { gap: 3 })
    y += 1
  }

  // Por região (2 colunas): é por região que se corta.
  const zones = r.zones.filter((z) => z.text)
  if (zones.length) {
    section('Por região', 24)
    const colW = (NOTE_W - 4) / 2
    for (let i = 0; i < zones.length; i += 2) {
      const pair = zones.slice(i, i + 2)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      const wrapped = pair.map((z) => doc.splitTextToSize(pdfSafe(z.text), colW - 8) as string[])
      const h = Math.max(...wrapped.map((l) => l.length)) * 4.3 + 11
      room(h + 3)
      pair.forEach((z, j) => {
        const x = MARGIN + j * (colW + 4)
        doc.setFillColor(...SAND)
        doc.roundedRect(x, y, colW, h, 2.5, 2.5, 'F')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8)
        doc.setTextColor(...BRAND)
        doc.setCharSpace(0.4)
        doc.text(z.label.toUpperCase(), x + 4, y + 5.5)
        doc.setCharSpace(0)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9)
        doc.setTextColor(...TEXT)
        doc.text(wrapped[j], x + 4, y + 10.5, { lineHeightFactor: 1.3 })
      })
      y += h + 3
    }
    y += 1
  }

  if (r.behavior.length) {
    section('Como ele se comporta')
    bullets(r.behavior)
    y += 2
  }

  if (r.history || r.facts.length) {
    section('Histórico')
    if (r.history) para(r.history, { gap: 1 })
    if (r.facts.length) {
      const n = wrapNotes(doc, [{ rows: r.facts }])
      room(n.height)
      y = notesBlock(doc, n.blocks, y) - 4
    }
    y += 2
  }

  if (r.consider.length) {
    section('Vale considerar no corte')
    bullets(r.consider)
    y += 2
  }
  if (r.avoid.length) {
    section('Evitar')
    bullets(r.avoid, MUTED)
    y += 2
  }

  if (r.styles.length) {
    section('Cortes de referência')
    for (const s of r.styles) {
      para(s.name, { style: 'bold', size: 10, gap: 0.3 })
      para(s.why, { color: MUTED, size: 9, gap: 2.5 })
    }
  }

  if (r.routine) {
    section('Rotina')
    para(r.routine, { gap: 3 })
  }

  // Fotos (do melhor dia 2 recente e da última finalização), com momento, ângulo e data.
  const shots = r.photos.map((p, i) => ({ p, img: photos[i] }))
  if (shots.length) {
    const n = Math.max(3, shots.length)
    const gap = 4
    const w = (NOTE_W - (n - 1) * gap) / n
    const h = (w * 4) / 3
    section('Fotos', h + 10)
    shots.forEach(({ p, img }, i) => {
      const x = MARGIN + i * (w + gap)
      if (img) doc.addImage(img, 'JPEG', x, y, w, h, undefined, 'FAST')
      else {
        doc.setFillColor(...SAND)
        doc.rect(x, y, w, h, 'F')
      }
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(6.8)
      doc.setTextColor(...MUTED)
      doc.text((doc.splitTextToSize(p.label, w) as string[]).slice(0, 2), x + w / 2, y + h + 3.2, { align: 'center', lineHeightFactor: 1.2 })
    })
    y += h + 10
  }

  // Crédito logo acima do rodapé da última página: não sobra sozinho numa página nova quando as
  // fotos acabam no fim da página.
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED)
  doc.text(doc.splitTextToSize(pdfSafe(r.credit), NOTE_W) as string[], MARGIN, PAGE_H - 13, { lineHeightFactor: 1.2 })
  footers(doc)
  return doc.output('blob')
}
