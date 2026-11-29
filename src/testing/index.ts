export type PasteData = string | Readonly<Record<string, string>>

export function dispatchPaste(target: Element, data: PasteData): boolean {
  const entries: Record<string, string> =
    typeof data === 'string'
      ? {
          'text/html': data,
          'text/plain': new DOMParser().parseFromString(data, 'text/html').body.textContent,
        }
      : { ...data }
  let clipboardData: Pick<DataTransfer, 'types' | 'getData' | 'setData'>
  if (typeof DataTransfer === 'function') {
    clipboardData = new DataTransfer()
    for (const [type, value] of Object.entries(entries)) {
      clipboardData.setData(type, value)
    }
  } else {
    clipboardData = {
      get types() {
        return Object.keys(entries)
      },
      getData: (type) => entries[type] ?? '',
      setData: (type, value) => {
        entries[type] = value
      },
    }
  }
  const init = { bubbles: true, cancelable: true }
  const event =
    typeof ClipboardEvent === 'function'
      ? new ClipboardEvent('paste', init)
      : new Event('paste', init)
  Object.defineProperty(event, 'clipboardData', { value: clipboardData })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

const announceSelection = (): void => {
  document.dispatchEvent(new Event('selectionchange'))
}

export const setSelection = (
  startNode: Node,
  startOffset: number,
  endNode: Node,
  endOffset: number,
): void => {
  document.getSelection()?.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
  announceSelection()
}

export const setCaret = (node: Node, offset = 0): void => {
  setSelection(node, offset, node, offset)
}

export const selectContents = (node: Node): void => {
  document.getSelection()?.selectAllChildren(node)
  announceSelection()
}

export const flushSelection = async (): Promise<void> => {
  announceSelection()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

const caretRangeIn = (target: Element): Range => {
  const selection = document.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined
  if (!range || !target.contains(range.commonAncestorContainer)) {
    throw new Error('typeText needs the caret inside the target: call setCaret first')
  }
  return range
}

const insertAtCaret = (target: Element, character: string): void => {
  const range = caretRangeIn(target)
  range.deleteContents()
  const { startContainer, startOffset } = range
  if (startContainer.nodeType === Node.TEXT_NODE) {
    ;(startContainer as Text).insertData(startOffset, character)
    setCaret(startContainer, startOffset + character.length)
    return
  }
  const placeholderBreak = startContainer.childNodes[startOffset]
  if (placeholderBreak?.nodeName === 'BR' && !placeholderBreak.nextSibling) {
    placeholderBreak.remove()
  }
  const typed = document.createTextNode(character)
  range.insertNode(typed)
  setCaret(typed, character.length)
}

export const typeText = (target: Element, text: string): void => {
  for (const character of text) {
    caretRangeIn(target)
    const init = { bubbles: true, inputType: 'insertText', data: character }
    if (target.dispatchEvent(new InputEvent('beforeinput', { ...init, cancelable: true }))) {
      insertAtCaret(target, character)
      target.dispatchEvent(new InputEvent('input', init))
    }
  }
}
