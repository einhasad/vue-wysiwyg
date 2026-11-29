import type { Editor, Module } from '../core/types.js'
import { liftOut, selectedTexts } from '../shared/marks.js'

declare module '../core/types.js' {
  interface Commands {
    clearFormat: undefined
  }
}

export interface ClearFormatOptions {
  readonly keep?: readonly string[]
}

export const clearFormat = ({ keep = ['a'] }: ClearFormatOptions = {}): Module => {
  const isFormat = (editor: Editor, node: Node): boolean => {
    const { localName } = node as Element
    return editor.schema.tags.get(localName)?.kind === 'inline' && !keep.includes(localName)
  }

  const formatAround = (editor: Editor, node: Node): Element | undefined => {
    for (
      let current = node.parentNode;
      current && current !== editor.root;
      current = current.parentNode
    ) {
      if (isFormat(editor, current)) {
        return current as Element
      }
    }
    return undefined
  }

  const clear = (editor: Editor): boolean => {
    const range = editor.selection.range()
    if (!range || range.collapsed) {
      return false
    }
    const selected = [...editor.root.querySelectorAll('*')].filter((element) =>
      range.intersectsNode(element),
    )
    const emptyFormats = (): Element[] =>
      [...editor.root.querySelectorAll('*')].filter(
        (element) =>
          isFormat(editor, element) &&
          !element.textContent &&
          selected.some((node) => element.contains(node)),
      )
    if (
      !emptyFormats().length &&
      !selectedTexts(editor, range).some((text) => formatAround(editor, text))
    ) {
      return false
    }
    const texts = selectedTexts(editor, range, true)
    for (const text of texts) {
      for (let mark = formatAround(editor, text); mark; mark = formatAround(editor, text)) {
        liftOut(text, mark)
      }
    }
    for (const element of emptyFormats()) {
      element.replaceWith(...element.childNodes)
    }
    const first = texts[0]
    const last = texts.at(-1)
    if (first && last) {
      editor.root.ownerDocument.getSelection()?.setBaseAndExtent(first, 0, last, last.length)
    }
    return true
  }

  return {
    name: 'clearFormat',
    commands: {
      clearFormat: {
        run: clear,
        isEnabled: (editor: Editor) => !editor.selection.range()?.collapsed,
      },
    },
  }
}
