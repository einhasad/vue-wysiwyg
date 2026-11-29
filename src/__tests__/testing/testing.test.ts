import { runInThisContext } from 'node:vm'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick } from 'vue'
import { createEditor } from '../../core/editor.js'
import type { Editor, Module } from '../../core/types.js'
import { bold } from '../../modules/bold.js'
import { characterCount } from '../../modules/character-count.js'
import { heading } from '../../modules/heading.js'
import { markdownShortcuts } from '../../modules/markdown-shortcuts.js'
import { starterKit } from '../../modules/index.js'
import { paste } from '../../modules/paste.js'
import {
  dispatchPaste,
  flushSelection,
  selectContents,
  setCaret,
  setSelection,
  typeText,
} from '../../testing/index.js'
import { EditorToolbar } from '../../theme/index.js'
import { WysiwygEditor } from '../../vue/index.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const editorWith = (content: string, modules: Module[] = [bold()]): Editor =>
  createEditor({
    element: document.body.appendChild(document.createElement('div')),
    content,
    modules,
  })

const selectionChanges = (): { count: number } => {
  const seen = { count: 0 }
  document.addEventListener('selectionchange', () => {
    seen.count += 1
  })
  return seen
}

const pasteEvents = (target: Element): ClipboardEvent[] => {
  const events: ClipboardEvent[] = []
  target.addEventListener('paste', (event) => events.push(event as ClipboardEvent))
  return events
}

describe('dispatchPaste', () => {
  it('pastes an HTML string as text/html with its text as text/plain', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const events = pasteEvents(document.body)
    dispatchPaste(target, '<p>Hello <strong>world</strong></p><p>again</p>')
    const [event] = events
    expect(events).toHaveLength(1)
    expect(event?.type).toBe('paste')
    expect(event?.target).toBe(target)
    expect(event?.bubbles).toBe(true)
    expect(event?.cancelable).toBe(true)
    expect([...(event?.clipboardData?.types ?? [])]).toEqual(['text/html', 'text/plain'])
    expect(event?.clipboardData?.getData('text/html')).toBe(
      '<p>Hello <strong>world</strong></p><p>again</p>',
    )
    expect(event?.clipboardData?.getData('text/plain')).toBe('Hello worldagain')
    expect(event?.clipboardData?.getData('text/uri-list')).toBe('')
  })

  it('pastes exactly the given clipboard types', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const events = pasteEvents(target)
    const data = { 'text/plain': 'https://example.com' }
    dispatchPaste(target, data)
    const clipboard = events[0]?.clipboardData
    expect([...(clipboard?.types ?? [])]).toEqual(['text/plain'])
    expect(clipboard?.getData('text/plain')).toBe('https://example.com')
    expect(clipboard?.getData('text/html')).toBe('')
    clipboard?.setData('text/html', '<p>set by a handler</p>')
    expect(clipboard?.getData('text/html')).toBe('<p>set by a handler</p>')
    expect(data).toEqual({ 'text/plain': 'https://example.com' })
  })

  it('returns whether a handler took the paste', () => {
    const target = document.body.appendChild(document.createElement('div'))
    expect(dispatchPaste(target, '<p>a</p>')).toBe(false)
    target.addEventListener('paste', (event) => {
      event.preventDefault()
    })
    expect(dispatchPaste(target, '<p>a</p>')).toBe(true)
  })

  it('pastes into an editor at the caret through the sanitizer', () => {
    const editor = editorWith('<p>one</p>', [bold(), paste()])
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 3)
    expect(
      dispatchPaste(editor.root, '<b onclick="alert(1)">two</b><script>alert(2)</script>'),
    ).toBe(true)
    expect(editor.getHTML()).toBe('<p>one<strong>two</strong></p>')
  })

  it('uses the DataTransfer and ClipboardEvent of the browser when it has them', () => {
    class BrowserDataTransfer {
      private readonly entries = new Map<string, string>()

      get types(): string[] {
        return [...this.entries.keys()]
      }

      setData(type: string, value: string): void {
        this.entries.set(type, value)
      }

      getData(type: string): string {
        return this.entries.get(type) ?? ''
      }
    }
    class BrowserClipboardEvent extends Event {}
    vi.stubGlobal('DataTransfer', BrowserDataTransfer)
    vi.stubGlobal('ClipboardEvent', BrowserClipboardEvent)
    const target = document.body.appendChild(document.createElement('div'))
    const events = pasteEvents(target)
    dispatchPaste(target, { 'text/html': '<p>a</p>', 'text/plain': 'a' })
    expect(events[0]).toBeInstanceOf(BrowserClipboardEvent)
    expect(events[0]?.clipboardData).toBeInstanceOf(BrowserDataTransfer)
    expect(events[0]?.clipboardData?.types).toEqual(['text/html', 'text/plain'])
    expect(events[0]?.clipboardData?.getData('text/html')).toBe('<p>a</p>')
    expect(events[0]?.bubbles).toBe(true)
    expect(events[0]?.cancelable).toBe(true)
  })

  it('runs from its own source text, the way Playwright sends it to the page', () => {
    const editor = editorWith('<p>one</p>', [bold(), paste()])
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 0)
    const inPage = runInThisContext(`(${dispatchPaste.toString()})`) as typeof dispatchPaste
    expect(inPage).not.toBe(dispatchPaste)
    expect(inPage(editor.root, { 'text/html': '<strong>zero</strong> ' })).toBe(true)
    expect(editor.getHTML()).toBe('<p><strong>zero</strong> one</p>')
  })
})

describe('setCaret, setSelection and selectContents', () => {
  it('setCaret puts a collapsed selection at the offset and announces it', () => {
    const editor = editorWith('<p>hello</p>')
    const text = editor.root.querySelector('p')?.firstChild as Text
    const seen = selectionChanges()
    setCaret(text, 2)
    const selection = document.getSelection()
    expect(selection?.isCollapsed).toBe(true)
    expect([selection?.anchorNode, selection?.anchorOffset]).toEqual([text, 2])
    expect(seen.count).toBeGreaterThan(0)
  })

  it('setCaret without an offset goes to the start of the node', () => {
    const editor = editorWith('<p>hello</p>')
    const paragraph = editor.root.querySelector('p') as Element
    setCaret(paragraph)
    expect([document.getSelection()?.anchorNode, document.getSelection()?.anchorOffset]).toEqual([
      paragraph,
      0,
    ])
  })

  it('setSelection selects from one point to another and announces it', () => {
    const editor = editorWith('<p>hello</p><p>world</p>')
    const [first, second] = [...editor.root.querySelectorAll('p')].map(
      (paragraph) => paragraph.firstChild as Text,
    )
    const seen = selectionChanges()
    setSelection(first as Text, 3, second as Text, 2)
    expect(document.getSelection()?.toString().replace(/\s+/g, '')).toBe('lowo')
    expect(document.getSelection()?.anchorNode).toBe(first)
    expect(document.getSelection()?.focusNode).toBe(second)
    expect(seen.count).toBeGreaterThan(0)
  })

  it('selectContents selects everything inside the node and announces it', () => {
    const editor = editorWith('<p>hello <strong>bold</strong></p><p>world</p>')
    const seen = selectionChanges()
    selectContents(editor.root.querySelector('p') as Element)
    expect(document.getSelection()?.toString()).toBe('hello bold')
    expect(seen.count).toBeGreaterThan(0)
    expect(editor.exec('bold')).toBe(true)
    expect(editor.getHTML()).toBe('<p><strong>hello bold</strong></p><p>world</p>')
  })
})

describe('typeText', () => {
  const inputLog = (target: Element): string[] => {
    const log: string[] = []
    for (const type of ['beforeinput', 'input']) {
      target.addEventListener(type, (event) => {
        const { inputType, data, cancelable, bubbles } = event as InputEvent
        log.push(`${type} ${inputType} ${String(data)} ${String(cancelable)} ${String(bubbles)}`)
      })
    }
    return log
  }

  it('types at the caret, one beforeinput and input per character', () => {
    const editor = editorWith('<p>hello</p>')
    const text = editor.root.querySelector('p')?.firstChild as Text
    setCaret(text, 5)
    const log = inputLog(editor.root)
    const updates = vi.fn()
    editor.on('update', updates)
    typeText(editor.root, ' yo')
    expect(editor.getHTML()).toBe('<p>hello yo</p>')
    expect(log).toEqual([
      'beforeinput insertText   true true',
      'input insertText   false true',
      'beforeinput insertText y true true',
      'input insertText y false true',
      'beforeinput insertText o true true',
      'input insertText o false true',
    ])
    expect(updates).toHaveBeenCalledTimes(3)
    expect(document.getSelection()?.isCollapsed).toBe(true)
    expect(document.getSelection()?.anchorOffset).toBe(8)
  })

  it('types in the middle of a text', () => {
    const editor = editorWith('<p>held</p>')
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 2)
    typeText(editor.root, 'l wor')
    expect(editor.getHTML()).toBe('<p>hel world</p>')
  })

  it('replaces the selected text', () => {
    const editor = editorWith('<p>hello world</p>')
    const text = editor.root.querySelector('p')?.firstChild as Text
    setSelection(text, 0, text, 5)
    typeText(editor.root, 'bye')
    expect(editor.getHTML()).toBe('<p>bye world</p>')
  })

  it('types into an empty paragraph and drops its placeholder line break', () => {
    const editor = editorWith('')
    expect(editor.root.innerHTML).toBe('<p><br></p>')
    setCaret(editor.root.querySelector('p') as Element)
    typeText(editor.root, 'ab')
    expect(editor.root.innerHTML).toBe('<p>ab</p>')
    expect(editor.getHTML()).toBe('<p>ab</p>')
  })

  it('types after an element when the caret is between nodes', () => {
    const editor = editorWith('<p><strong>a</strong><br>b</p>')
    setCaret(editor.root.querySelector('p') as Element, 1)
    typeText(editor.root, 'x')
    expect(editor.getHTML()).toBe('<p><strong>a</strong>x<br>b</p>')
  })

  it('types an emoji as one character', () => {
    const editor = editorWith('<p>a</p>')
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 1)
    const log = inputLog(editor.root)
    typeText(editor.root, '🙂')
    expect(log).toHaveLength(2)
    expect(editor.getHTML()).toBe('<p>a🙂</p>')
  })

  it('does not insert a character whose beforeinput a module prevented', () => {
    const editor = editorWith('<p>abc</p>', [characterCount({ limit: 4 })])
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 3)
    const log = inputLog(editor.root)
    typeText(editor.root, 'de')
    expect(editor.getHTML()).toBe('<p>abcd</p>')
    expect(log.filter((entry) => entry.startsWith('input'))).toHaveLength(1)
    expect(log.filter((entry) => entry.startsWith('beforeinput'))).toHaveLength(2)
  })

  it('triggers what typing triggers: a Markdown shortcut', () => {
    const editor = editorWith('', [bold(), heading(), markdownShortcuts()])
    setCaret(editor.root.querySelector('p') as Element)
    typeText(editor.root, '## Title')
    expect(editor.getHTML()).toBe('<h2>Title</h2>')
  })

  it.each([
    ['there is no selection', (): void => document.getSelection()?.removeAllRanges()],
    [
      'the caret is outside the target',
      (): void => {
        const outside = document.body.appendChild(document.createElement('p'))
        outside.textContent = 'outside'
        setCaret(outside.firstChild as Text, 1)
      },
    ],
  ])('throws when %s', (_, arrange) => {
    const editor = editorWith('<p>a</p>')
    arrange()
    const log = inputLog(editor.root)
    expect(() => {
      typeText(editor.root, 'x')
    }).toThrow('typeText needs the caret inside the target: call setCaret first')
    expect(log).toEqual([])
    expect(editor.getHTML()).toBe('<p>a</p>')
  })

  it('types nothing for an empty text, without a caret', () => {
    const editor = editorWith('<p>a</p>')
    document.getSelection()?.removeAllRanges()
    typeText(editor.root, '')
    expect(editor.getHTML()).toBe('<p>a</p>')
  })
})

describe('README example', () => {
  it('types, pastes and reads the selection state of a headless editor', async () => {
    const editor = createEditor({
      element: document.body.appendChild(document.createElement('div')),
      content: '<p>Hello</p>',
      modules: starterKit(),
    })
    const boldAtCaret: boolean[] = []
    editor.on('selection', () => boldAtCaret.push(editor.isActive('bold')))

    setCaret(editor.root.querySelector('p')?.firstChild as Text, 5)
    typeText(editor.root, ' world')
    dispatchPaste(editor.root, '<b onclick="alert(1)">!</b>')
    expect(editor.getHTML()).toBe('<p>Hello world<strong>!</strong></p>')

    selectContents(editor.root.querySelector('strong') as Element)
    await flushSelection()
    expect(boldAtCaret.at(-1)).toBe(true)
  })

  it('types, pastes and reads the toolbar state of a mounted WysiwygEditor', async () => {
    const wrapper = mount(WysiwygEditor, {
      props: { modelValue: '<p>Hello</p>', modules: starterKit() },
      slots: {
        toolbar: (slot?: { editor: Editor }) => slot && h(EditorToolbar, { editor: slot.editor }),
      },
      attachTo: document.body,
    })
    await nextTick()
    const textbox = wrapper.get('[role="textbox"]').element
    const paragraph = textbox.querySelector('p') as HTMLParagraphElement

    setCaret(paragraph.firstChild as Text, 5)
    typeText(textbox, ' world')
    dispatchPaste(textbox, '<b onclick="alert(1)">!</b>')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      '<p>Hello world<strong>!</strong></p>',
    ])

    selectContents(paragraph.querySelector('strong') as Element)
    await flushSelection()
    expect(wrapper.get('[data-command="bold"]').attributes('aria-pressed')).toBe('true')
    wrapper.unmount()
  })
})

describe('flushSelection', () => {
  it('resolves after the editor has read the new selection', async () => {
    const editor = editorWith('<p>plain <strong>bold</strong></p>')
    const selections = vi.fn()
    editor.on('selection', selections)
    document.getSelection()?.collapse(editor.root.querySelector('strong')?.firstChild as Text, 2)
    await flushSelection()
    expect(selections).toHaveBeenCalledTimes(1)
  })

  it('lets a toolbar show the state of the new caret position', async () => {
    const editor = editorWith('<p>plain <strong>bold</strong></p>')
    const wrapper = mount(EditorToolbar, { props: { editor }, attachTo: document.body })
    const boldButton = wrapper.get('[data-command="bold"]')
    setCaret(editor.root.querySelector('strong')?.firstChild as Text, 2)
    expect(boldButton.attributes('aria-pressed')).toBe('false')
    await flushSelection()
    expect(boldButton.attributes('aria-pressed')).toBe('true')
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 2)
    await flushSelection()
    expect(boldButton.attributes('aria-pressed')).toBe('false')
    wrapper.unmount()
  })
})
