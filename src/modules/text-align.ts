import type { Editor, Module } from '../core/types.js'
import { isLineActive, selectedLines } from '../shared/blocks.js'

export type TextAlignment = 'left' | 'center' | 'right' | 'justify'

declare module '../core/types.js' {
  interface Commands {
    textAlign: TextAlignment
  }
}

const ALIGNMENTS: readonly TextAlignment[] = ['left', 'center', 'right', 'justify']

const declarations = (line: Element): string[] =>
  (line.getAttribute('style') ?? '').split(';').filter(Boolean)

const isAligned = (editor: Editor, alignment?: TextAlignment): boolean =>
  ALIGNMENTS.includes(alignment as TextAlignment) &&
  isLineActive(editor, (line) => declarations(line).includes(`text-align:${String(alignment)}`))

const align = (editor: Editor, alignment: TextAlignment): boolean => {
  const lines = selectedLines(editor)
  if (!ALIGNMENTS.includes(alignment) || !lines.length) {
    return false
  }
  const added = isAligned(editor, alignment) ? [] : [`text-align:${alignment}`]
  for (const line of lines) {
    const style = [
      ...added,
      ...declarations(line).filter((declaration) => !declaration.startsWith('text-align:')),
    ].join(';')
    if (style) {
      line.setAttribute('style', style)
    } else {
      line.removeAttribute('style')
    }
  }
  return true
}

export const textAlign = (): Module => ({
  name: 'textAlign',
  schema: { lineStyles: { 'text-align': ALIGNMENTS } },
  commands: {
    textAlign: {
      run: align,
      isActive: isAligned,
    },
  },
})
