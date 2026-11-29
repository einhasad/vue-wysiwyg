import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEditor } from '../../core/editor.js'
import type { Editor, Module } from '../../core/types.js'
import { bold } from '../../modules/bold.js'
import { clearFormat } from '../../modules/clear-format.js'
import { heading } from '../../modules/heading.js'
import { history } from '../../modules/history.js'
import { italic } from '../../modules/italic.js'
import { link } from '../../modules/link.js'
import { lists } from '../../modules/lists.js'
import { textAlign } from '../../modules/text-align.js'
import { underline } from '../../modules/underline.js'
import {
  defaultToolbarItems,
  EditorToolbar,
  type ToolbarButtonSlotProps,
  type ToolbarItem,
} from '../../theme/editor-toolbar.js'
import type { EditorMessages } from '../../theme/messages.js'
import { dispatch, keyDown, select } from '../core/helpers.js'

type Toolbar = VueWrapper<InstanceType<typeof EditorToolbar>>

const ALL_MODULES = (): Module[] => [
  bold(),
  italic(),
  underline(),
  heading({ levels: [2, 3] }),
  lists(),
  link(),
  history(),
]

const mountToolbar = (
  content = '<p>abc</p>',
  modules: Module[] = ALL_MODULES(),
  messages?: Partial<EditorMessages>,
): { editor: Editor; wrapper: Toolbar } => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = createEditor({ element, content, modules })
  const wrapper = mount(EditorToolbar, { props: { editor, messages }, attachTo: document.body })
  return { editor, wrapper }
}

const buttons = (wrapper: Toolbar): HTMLButtonElement[] =>
  wrapper.findAll<HTMLButtonElement>('[role=toolbar] button').map((button) => button.element)

const button = (wrapper: Toolbar, label: string): HTMLButtonElement =>
  wrapper.get<HTMLButtonElement>(`[role=toolbar] [aria-label="${label}"]`).element

const selectionChange = async (): Promise<void> => {
  document.dispatchEvent(new Event('selectionchange'))
  await new Promise((resolve) => requestAnimationFrame(resolve))
}

const selectText = (editor: Editor, start: number, end: number, index = 0): Text => {
  const text = editor.root.children[index]?.firstChild as Text
  select(text, start, text, end)
  return text
}

const pressOn = (target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

describe('EditorToolbar', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('renders nothing without an editor', () => {
    const wrapper = mount(EditorToolbar, { props: { editor: null } })
    expect(wrapper.find('[role=toolbar]').exists()).toBe(false)
  })

  it('shows buttons only for the commands of the editor, headings from its levels', () => {
    const { wrapper } = mountToolbar()
    expect(buttons(wrapper).map((element) => element.getAttribute('aria-label'))).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Heading 2',
      'Heading 3',
      'Bulleted list',
      'Numbered list',
      'Decrease indent',
      'Increase indent',
      'Link',
      'Undo',
      'Redo',
    ])
    expect(buttons(wrapper).map((element) => element.dataset['glyph'])).toEqual([
      'B',
      'I',
      'U',
      'H2',
      'H3',
      '•',
      '1.',
      '⇤',
      '⇥',
      '↗',
      '↶',
      '↷',
    ])
    for (const element of buttons(wrapper)) {
      expect(element.textContent).toBe('')
      expect(element.type).toBe('button')
      expect(element.title).toBe(element.getAttribute('aria-label'))
    }
  })

  it('marks every button with its command, and heading buttons with their level', () => {
    const { wrapper } = mountToolbar()
    expect(
      buttons(wrapper).map(({ dataset }) => [dataset['command'], dataset['level'], dataset['arg']]),
    ).toEqual([
      ['bold', undefined, undefined],
      ['italic', undefined, undefined],
      ['underline', undefined, undefined],
      ['heading', '2', undefined],
      ['heading', '3', undefined],
      ['bulletList', undefined, undefined],
      ['orderedList', undefined, undefined],
      ['outdentList', undefined, undefined],
      ['indentList', undefined, undefined],
      ['link', undefined, undefined],
      ['undo', undefined, undefined],
      ['redo', undefined, undefined],
    ])
    expect(wrapper.get('[data-command="heading"][data-level="3"]').attributes('aria-label')).toBe(
      'Heading 3',
    )
  })

  it('marks a button of an item with an argument with data-arg', () => {
    const element = document.body.appendChild(document.createElement('div'))
    const editor = createEditor({ element, modules: ALL_MODULES() })
    const wrapper = mount(EditorToolbar, {
      props: {
        editor,
        items: [
          { command: 'heading', glyph: 'T', arg: 2 },
          { command: 'bold', glyph: 'B' },
        ],
      },
    })
    expect(
      buttons(wrapper).map(({ dataset }) => [dataset['command'], dataset['level'], dataset['arg']]),
    ).toEqual([
      ['heading', undefined, '2'],
      ['bold', undefined, undefined],
    ])
  })

  it('shows the indent buttons only with the lists module, without a pressed state', () => {
    const { wrapper } = mountToolbar('<p>a</p>', [bold(), history()])
    expect(wrapper.find('[data-command="indentList"]').exists()).toBe(false)
    expect(wrapper.find('[data-command="outdentList"]').exists()).toBe(false)

    const withLists = mountToolbar('<ul><li>one</li><li>two</li></ul>', [lists({ types: ['ul'] })])
    expect(
      buttons(withLists.wrapper).map((element) => [
        element.getAttribute('aria-label'),
        element.dataset['glyph'],
        element.hasAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['Bulleted list', '•', true],
      ['Decrease indent', '⇤', false],
      ['Increase indent', '⇥', false],
    ])
  })

  it('indents and outdents the list item at the caret and disables what cannot run', async () => {
    const { editor, wrapper } = mountToolbar('<ul><li>one</li><li>two</li></ul><p>text</p>', [
      lists(),
    ])
    select(editor.root.querySelector('p')?.firstChild as Text, 1)
    await selectionChange()
    expect(button(wrapper, 'Increase indent').getAttribute('aria-disabled')).toBe('true')
    expect(button(wrapper, 'Decrease indent').getAttribute('aria-disabled')).toBe('true')

    select(editor.root.querySelector('li')?.firstChild as Text, 1)
    await selectionChange()
    expect(button(wrapper, 'Increase indent').getAttribute('aria-disabled')).toBe('true')
    expect(button(wrapper, 'Decrease indent').getAttribute('aria-disabled')).toBe('false')

    select(editor.root.querySelectorAll('li')[1]?.firstChild as Text, 1)
    await selectionChange()
    expect(button(wrapper, 'Increase indent').getAttribute('aria-disabled')).toBe('false')
    button(wrapper, 'Increase indent').click()
    expect(editor.getHTML()).toBe('<ul><li>one<ul><li>two</li></ul></li></ul><p>text</p>')
    button(wrapper, 'Decrease indent').click()
    expect(editor.getHTML()).toBe('<ul><li>one</li><li>two</li></ul><p>text</p>')
  })

  it('takes the indent labels from messages', () => {
    const { wrapper } = mountToolbar('<p>a</p>', [lists({ types: ['ol'] })], {
      indentList: 'Einzug vergrößern',
      outdentList: 'Einzug verkleinern',
    })
    expect(buttons(wrapper).map((element) => element.getAttribute('aria-label'))).toEqual([
      'Numbered list',
      'Einzug verkleinern',
      'Einzug vergrößern',
    ])
  })

  it('shows the clear formatting button only with the clearFormat module, after the marks', () => {
    const without = mountToolbar()
    expect(without.wrapper.find('[data-command="clearFormat"]').exists()).toBe(false)

    const { wrapper } = mountToolbar('<p>abc</p>', [...ALL_MODULES(), clearFormat()])
    expect(
      buttons(wrapper)
        .slice(0, 5)
        .map((element) => [
          element.getAttribute('aria-label'),
          element.dataset['glyph'],
          element.hasAttribute('aria-pressed'),
        ]),
    ).toEqual([
      ['Bold', 'B', true],
      ['Italic', 'I', true],
      ['Underline', 'U', true],
      ['Clear formatting', 'Tx', false],
      ['Heading 2', 'H2', true],
    ])
  })

  it('clears the marks of the selection from the toolbar and is disabled at a caret', async () => {
    const { editor, wrapper } = mountToolbar(
      '<p><strong>ab<em>cd</em></strong></p>',
      [...ALL_MODULES(), clearFormat()],
      { clearFormat: 'Format entfernen' },
    )
    const clear = button(wrapper, 'Format entfernen')
    select(editor.root.querySelector('em')?.firstChild as Text, 1)
    await selectionChange()
    expect(clear.getAttribute('aria-disabled')).toBe('true')

    const range = document.createRange()
    range.selectNodeContents(editor.root)
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(range)
    await selectionChange()
    expect(clear.getAttribute('aria-disabled')).toBe('false')
    clear.click()
    expect(editor.getHTML()).toBe('<p>abcd</p>')
  })

  describe('text alignment', () => {
    const alignButtons = (wrapper: Toolbar): HTMLButtonElement[] =>
      buttons(wrapper).filter((element) => element.dataset['command'] === 'textAlign')

    it('shows no alignment buttons without the textAlign module', () => {
      const { wrapper } = mountToolbar()
      expect(alignButtons(wrapper)).toEqual([])
    })

    it('shows four alignment buttons with the module, after the indent buttons', () => {
      const { wrapper } = mountToolbar('<p>abc</p>', [...ALL_MODULES(), textAlign()])
      expect(
        alignButtons(wrapper).map((element) => [
          element.getAttribute('aria-label'),
          element.dataset['arg'],
          element.dataset['glyph'],
          element.getAttribute('aria-pressed'),
        ]),
      ).toEqual([
        ['Align left', 'left', 'L', 'false'],
        ['Align center', 'center', 'C', 'false'],
        ['Align right', 'right', 'R', 'false'],
        ['Justify', 'justify', 'J', 'false'],
      ])
      const labels = buttons(wrapper).map((element) => element.getAttribute('aria-label'))
      expect(labels.slice(labels.indexOf('Increase indent'), labels.indexOf('Link') + 1)).toEqual([
        'Increase indent',
        'Align left',
        'Align center',
        'Align right',
        'Justify',
        'Link',
      ])
    })

    it('aligns the block at the caret and presses only the active alignment', async () => {
      const { editor, wrapper } = mountToolbar('<p>abc</p><p style="text-align:right">def</p>', [
        ...ALL_MODULES(),
        textAlign(),
      ])
      selectText(editor, 1, 1)
      button(wrapper, 'Align center').click()
      await nextTick()
      expect(editor.getHTML()).toBe(
        '<p style="text-align:center">abc</p><p style="text-align:right">def</p>',
      )
      expect(alignButtons(wrapper).map((element) => element.getAttribute('aria-pressed'))).toEqual([
        'false',
        'true',
        'false',
        'false',
      ])

      selectText(editor, 1, 1, 1)
      await selectionChange()
      expect(alignButtons(wrapper).map((element) => element.getAttribute('aria-pressed'))).toEqual([
        'false',
        'false',
        'true',
        'false',
      ])
      button(wrapper, 'Align right').click()
      expect(editor.getHTML()).toBe('<p style="text-align:center">abc</p><p>def</p>')
    })

    it('takes the alignment labels from messages', () => {
      const { wrapper } = mountToolbar('<p>abc</p>', [textAlign()], {
        textAlignLeft: 'Linksbündig',
        textAlignJustify: 'Blocksatz',
      })
      expect(buttons(wrapper).map((element) => element.getAttribute('aria-label'))).toEqual([
        'Linksbündig',
        'Align center',
        'Align right',
        'Blocksatz',
      ])
    })

    it('falls back to the command message for an argument without its own message', () => {
      const element = document.body.appendChild(document.createElement('div'))
      const editor = createEditor({ element, modules: [bold(), heading({ levels: [2] })] })
      const wrapper = mount(EditorToolbar, {
        props: {
          editor,
          items: [{ command: 'bold', glyph: 'B', arg: 'loud' }],
        },
      })
      expect(buttons(wrapper).map((button) => button.getAttribute('aria-label'))).toEqual(['Bold'])
    })
  })

  it('shows only bold when the editor has only bold', () => {
    const { wrapper } = mountToolbar('<p>a</p>', [bold()])
    expect(buttons(wrapper).map((element) => element.getAttribute('aria-label'))).toEqual(['Bold'])
  })

  it.each([
    [['ul'], 'Bulleted list', 'Numbered list'],
    [['ol'], 'Numbered list', 'Bulleted list'],
  ] as const)('shows only the list button of lists %j', (types, shown, hidden) => {
    const { wrapper } = mountToolbar('<p>a</p>', [lists({ types })])
    const labels = buttons(wrapper).map((element) => element.getAttribute('aria-label'))
    expect(labels).toContain(shown)
    expect(labels).not.toContain(hidden)
  })

  it('takes labels from messages merged over the defaults', () => {
    const { wrapper } = mountToolbar('<p>a</p>', [bold(), heading({ levels: [1] })], {
      toolbar: 'Format',
      bold: 'Fett',
      heading: 'Überschrift {level}',
    })
    expect(wrapper.get('[role=toolbar]').attributes('aria-label')).toBe('Format')
    expect(buttons(wrapper).map((element) => element.getAttribute('aria-label'))).toEqual([
      'Fett',
      'Überschrift 1',
    ])
  })

  it('renders icons through the icon slot', () => {
    const element = document.body.appendChild(document.createElement('div'))
    const editor = createEditor({ element, modules: [bold(), heading({ levels: [2] })] })
    const wrapper = mount(EditorToolbar, {
      props: { editor },
      slots: {
        icon: (item?: ToolbarItem) =>
          h('i', `${String(item?.command)}${String(item?.level ?? '')}:${String(item?.glyph)}`),
      },
    })
    expect(wrapper.findAll('i').map((icon) => icon.text())).toEqual(['bold:B', 'heading2:H2'])
  })

  describe('items', () => {
    const mountItems = (
      items: readonly ToolbarItem[],
      modules: Module[] = ALL_MODULES(),
      messages?: Partial<EditorMessages>,
    ): { editor: Editor; wrapper: Toolbar } => {
      const element = document.body.appendChild(document.createElement('div'))
      const editor = createEditor({ element, content: '<p>abc</p>', modules })
      const wrapper = mount(EditorToolbar, {
        props: { editor, items, messages },
        attachTo: document.body,
      })
      return { editor, wrapper }
    }
    const labelsOf = (wrapper: Toolbar): (string | null)[] =>
      buttons(wrapper).map((element) => element.getAttribute('aria-label'))

    it('exports the default items the toolbar renders without the prop', () => {
      const { wrapper } = mountToolbar()
      const custom = mountItems(defaultToolbarItems)
      expect(labelsOf(custom.wrapper)).toEqual(labelsOf(wrapper))
      expect(defaultToolbarItems.slice(0, 3)).toEqual([
        { command: 'bold', glyph: 'B' },
        { command: 'italic', glyph: 'I' },
        { command: 'underline', glyph: 'U' },
      ])
    })

    it('renders the given items in their order, only for installed commands', () => {
      const { wrapper } = mountItems(
        [
          { command: 'redo', glyph: '↷' },
          { command: 'link', glyph: '↗' },
          { command: 'bold', glyph: 'B' },
          { command: 'heading', glyph: 'H1', level: 1 },
        ],
        [bold(), history(), heading({ levels: [2] })],
      )
      expect(labelsOf(wrapper)).toEqual(['Redo', 'Bold'])
    })

    it('leaves out default items through a filter', () => {
      const { wrapper } = mountItems(
        defaultToolbarItems.filter(({ command }) => command !== 'heading' && command !== 'link'),
      )
      expect(labelsOf(wrapper)).toEqual([
        'Bold',
        'Italic',
        'Underline',
        'Bulleted list',
        'Numbered list',
        'Decrease indent',
        'Increase indent',
        'Undo',
        'Redo',
      ])
    })

    it('passes arg to the command and its pressed state, and names the button by label', async () => {
      const { editor, wrapper } = mountItems([
        { command: 'heading', glyph: 'T', arg: 2, label: 'Title' },
        { command: 'heading', glyph: 'S', arg: 3 },
      ])
      expect(labelsOf(wrapper)).toEqual(['Title', 'Heading 3'])
      expect(button(wrapper, 'Title').title).toBe('Title')
      selectText(editor, 1, 1)
      button(wrapper, 'Title').click()
      await nextTick()
      expect(editor.getHTML()).toBe('<h2>abc</h2>')
      expect(button(wrapper, 'Title').getAttribute('aria-pressed')).toBe('true')
      expect(button(wrapper, 'Heading 3').getAttribute('aria-pressed')).toBe('false')
    })

    it('prefers label over messages and arg over level', () => {
      const { editor, wrapper } = mountItems(
        [
          { command: 'bold', glyph: 'B', label: 'Strong' },
          { command: 'heading', glyph: 'H', level: 2, arg: 3 },
        ],
        ALL_MODULES(),
        { bold: 'Fett', heading: 'Ebene {level}' },
      )
      expect(labelsOf(wrapper)).toEqual(['Strong', 'Ebene 3'])
      selectText(editor, 1, 1)
      button(wrapper, 'Ebene 3').click()
      expect(editor.getHTML()).toBe('<h3>abc</h3>')
    })

    it('names a button of a command without a message by the command', () => {
      const stamp: Module = {
        name: 'stamp',
        commands: { stamp: { run: () => true } },
      }
      const { wrapper } = mountItems(
        [{ command: 'stamp' as ToolbarItem['command'], glyph: 'S' }],
        [stamp],
      )
      expect(labelsOf(wrapper)).toEqual(['stamp'])
    })

    it('keeps one tab stop when the items shrink below the focused button', async () => {
      const { wrapper } = mountItems(defaultToolbarItems)
      button(wrapper, 'Redo').focus()
      await nextTick()
      await wrapper.setProps({ items: defaultToolbarItems.slice(0, 2) })
      expect(buttons(wrapper).map((element) => element.tabIndex)).toEqual([-1, 0])
    })
  })

  describe('button slot', () => {
    type ButtonSlotProps = ToolbarButtonSlotProps

    const mountSlot = (
      render: (props: ButtonSlotProps) => ReturnType<typeof h>,
      content = '<p>abc</p>',
      modules: Module[] = ALL_MODULES(),
    ): { editor: Editor; wrapper: Toolbar; calls: ButtonSlotProps[] } => {
      const element = document.body.appendChild(document.createElement('div'))
      const editor = createEditor({ element, content, modules })
      const calls: ButtonSlotProps[] = []
      const wrapper = mount(EditorToolbar, {
        props: { editor },
        slots: {
          button: (props?: ButtonSlotProps) => {
            calls.push(props as ButtonSlotProps)
            return render(props as ButtonSlotProps)
          },
        },
        attachTo: document.body,
      })
      return { editor, wrapper, calls }
    }

    const hostButton = ({ attrs, label, run, pressed }: ButtonSlotProps): ReturnType<typeof h> =>
      h('span', { class: 'host-wrap' }, [
        h(
          'button',
          { ...attrs, type: 'button', class: ['host', { on: pressed }], onClick: run },
          label,
        ),
      ])

    const nativeDisabled = (props: ButtonSlotProps): ReturnType<typeof h> =>
      h(
        'button',
        { ...props.attrs, type: 'button', disabled: props.disabled, onClick: props.run },
        props.label,
      )

    const hosts = (wrapper: Toolbar): HTMLButtonElement[] =>
      wrapper.findAll<HTMLButtonElement>('[role=toolbar] button').map(({ element }) => element)
    const host = (wrapper: Toolbar, label: string): HTMLButtonElement =>
      wrapper.get<HTMLButtonElement>(`[role=toolbar] button[aria-label="${label}"]`).element
    const tabStops = (wrapper: Toolbar): (string | null)[] =>
      hosts(wrapper)
        .filter((element) => element.tabIndex === 0)
        .map((element) => element.getAttribute('aria-label'))

    it('renders the host element for every item instead of the library button', () => {
      const { wrapper, calls } = mountSlot(hostButton)
      expect(wrapper.findAll('.vw-button')).toHaveLength(0)
      expect(hosts(wrapper).map((element) => element.textContent)).toEqual([
        'Bold',
        'Italic',
        'Underline',
        'Heading 2',
        'Heading 3',
        'Bulleted list',
        'Numbered list',
        'Decrease indent',
        'Increase indent',
        'Link',
        'Undo',
        'Redo',
      ])
      expect(wrapper.findAll('.host-wrap')).toHaveLength(12)
      const heading = calls.find(({ item }) => item.level === 3) as ButtonSlotProps
      expect(heading.item).toEqual({ command: 'heading', glyph: 'H3', level: 3 })
      expect(heading.label).toBe('Heading 3')
      expect(wrapper.get('[role=toolbar]').attributes('aria-controls')).toBe(
        (wrapper.props('editor') as Editor).root.id,
      )
    })

    it('gives the host the accessible state as attrs, without a click handler', () => {
      const { wrapper, calls } = mountSlot(hostButton)
      const bold = host(wrapper, 'Bold')
      expect(bold.title).toBe('Bold')
      expect(bold.getAttribute('aria-pressed')).toBe('false')
      expect(bold.getAttribute('aria-disabled')).toBe('false')
      expect(bold.dataset['command']).toBe('bold')
      expect(host(wrapper, 'Heading 2').dataset['level']).toBe('2')
      expect(host(wrapper, 'Undo').hasAttribute('aria-pressed')).toBe(false)
      expect(host(wrapper, 'Undo').getAttribute('aria-disabled')).toBe('true')
      const attrs = (calls[0] as ButtonSlotProps).attrs
      expect(Object.keys(attrs).sort()).toEqual([
        'aria-disabled',
        'aria-label',
        'aria-pressed',
        'data-arg',
        'data-command',
        'data-level',
        'onFocus',
        'onMousedown',
        'tabindex',
        'title',
      ])
    })

    it('passes pressed and disabled as booleans that follow the editor', async () => {
      const { editor, wrapper, calls } = mountSlot(hostButton, '<p><strong>ab</strong>cd</p>')
      const last = (command: string): ButtonSlotProps =>
        [...calls].reverse().find(({ item }) => item.command === command) as ButtonSlotProps
      expect([last('bold').pressed, last('bold').disabled]).toEqual([false, false])
      expect([last('undo').pressed, last('undo').disabled]).toEqual([undefined, true])
      select(editor.root.querySelector('strong')?.firstChild as Text, 1)
      await selectionChange()
      expect(last('bold').pressed).toBe(true)
      expect(host(wrapper, 'Bold').classList.contains('on')).toBe(true)
      editor.setReadonly(true)
      await nextTick()
      expect(last('bold').disabled).toBe(true)
    })

    it('runs the command once through run, restores the selection and keeps it on mousedown', async () => {
      const { editor, wrapper } = mountSlot(hostButton)
      selectText(editor, 0, 2)
      await selectionChange()
      expect(dispatch(host(wrapper, 'Bold'), 'mousedown').defaultPrevented).toBe(true)
      document.getSelection()?.removeAllRanges()
      host(wrapper, 'Bold').click()
      await nextTick()
      expect(editor.getHTML()).toBe('<p><strong>ab</strong>c</p>')
      host(wrapper, 'Heading 3').click()
      expect(editor.getHTML()).toBe('<h3><strong>ab</strong>c</h3>')
    })

    it('ignores run for a disabled command', () => {
      const { editor, calls } = mountSlot(hostButton)
      editor.setReadonly(true)
      selectText(editor, 0, 2)
      ;(calls.find(({ item }) => item.command === 'bold') as ButtonSlotProps).run()
      expect(editor.getHTML()).toBe('<p>abc</p>')
    })

    it('opens the link popover from run of the link item', async () => {
      const { editor, wrapper } = mountSlot(hostButton)
      selectText(editor, 0, 2)
      host(wrapper, 'Link').click()
      await nextTick()
      expect(wrapper.find('.vw-link-popover').exists()).toBe(true)
    })

    it('keeps one tab stop over wrapped host buttons and moves it with arrows, Home and End', async () => {
      const { wrapper } = mountSlot(hostButton)
      expect(tabStops(wrapper)).toEqual(['Bold'])
      host(wrapper, 'Bold').focus()
      const moves: [string, string][] = [
        ['ArrowRight', 'Italic'],
        ['ArrowLeft', 'Bold'],
        ['ArrowLeft', 'Redo'],
        ['ArrowRight', 'Bold'],
        ['End', 'Redo'],
        ['Home', 'Bold'],
      ]
      for (const [key, label] of moves) {
        expect(pressOn(document.activeElement as Element, key).defaultPrevented).toBe(true)
        await nextTick()
        expect(document.activeElement).toBe(host(wrapper, label))
        expect(tabStops(wrapper)).toEqual([label])
      }
    })

    it('focuses the host button on Alt+F10 and returns to the editor on Escape', async () => {
      const { editor, wrapper } = mountSlot(hostButton)
      host(wrapper, 'Italic').focus()
      await nextTick()
      ;(document.activeElement as HTMLElement).blur()
      const text = selectText(editor, 1, 2)
      expect(keyDown(editor, { key: 'F10', altKey: true }).defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(host(wrapper, 'Italic'))
      const focus = vi.spyOn(editor, 'focus')
      expect(pressOn(host(wrapper, 'Italic'), 'Escape').defaultPrevented).toBe(true)
      expect(focus).toHaveBeenCalledOnce()
      const range = editor.selection.range() as Range
      expect([range.startContainer, range.startOffset, range.endOffset]).toEqual([text, 1, 2])
    })

    it('skips natively disabled host buttons with the arrow keys', async () => {
      const { wrapper } = mountSlot(nativeDisabled)
      expect(host(wrapper, 'Undo').disabled).toBe(true)
      expect(host(wrapper, 'Redo').disabled).toBe(true)
      host(wrapper, 'Link').focus()
      pressOn(host(wrapper, 'Link'), 'ArrowRight')
      await nextTick()
      expect(document.activeElement).toBe(host(wrapper, 'Bold'))
      pressOn(host(wrapper, 'Bold'), 'ArrowLeft')
      await nextTick()
      expect(document.activeElement).toBe(host(wrapper, 'Link'))
      pressOn(host(wrapper, 'Link'), 'End')
      await nextTick()
      expect(document.activeElement).toBe(host(wrapper, 'Link'))
    })

    it('never leaves the tab stop on a disabled item', async () => {
      const { editor, wrapper } = mountSlot(nativeDisabled, '<p>abc</p>', [bold(), history()])
      selectText(editor, 0, 2)
      host(wrapper, 'Bold').click()
      await nextTick()
      host(wrapper, 'Undo').focus()
      await nextTick()
      expect(tabStops(wrapper)).toEqual(['Undo'])
      host(wrapper, 'Undo').click()
      await nextTick()
      expect(host(wrapper, 'Undo').disabled).toBe(true)
      expect(tabStops(wrapper)).toEqual(['Bold'])
    })

    it('starts the tab stop on the first host button that is not natively disabled', async () => {
      const element = document.body.appendChild(document.createElement('div'))
      const editor = createEditor({ element, content: '<p>abc</p>', modules: ALL_MODULES() })
      const wrapper = mount(EditorToolbar, {
        props: {
          editor,
          items: [
            { command: 'undo', glyph: '↶' },
            { command: 'redo', glyph: '↷' },
            { command: 'italic', glyph: 'I' },
            { command: 'bold', glyph: 'B' },
          ],
        },
        slots: { button: (props?: ButtonSlotProps) => nativeDisabled(props as ButtonSlotProps) },
        attachTo: document.body,
      })
      await nextTick()
      expect(tabStops(wrapper)).toEqual(['Italic'])
    })

    it('leaves the tab stop alone when every host button is natively disabled', async () => {
      const { editor, wrapper } = mountSlot(nativeDisabled)
      host(wrapper, 'Italic').focus()
      editor.setReadonly(true)
      await nextTick()
      expect(hosts(wrapper).every((element) => element.disabled)).toBe(true)
      expect(tabStops(wrapper)).toEqual(['Italic'])
    })

    it('keeps the tab stop on the active item when every item is disabled', async () => {
      const { editor, wrapper } = mountSlot(hostButton)
      host(wrapper, 'Italic').focus()
      editor.setReadonly(true)
      await nextTick()
      expect(tabStops(wrapper)).toEqual(['Italic'])
    })
  })

  it('renders the same button markup as before when no button slot is given', () => {
    const { wrapper } = mountToolbar('<p>abc</p>', [bold(), heading({ levels: [2] })])
    expect(wrapper.get('[role=toolbar]').element.innerHTML).toBe(
      '<button type="button" class="vw-button" tabindex="0" title="Bold" aria-label="Bold" aria-pressed="false" aria-disabled="false" data-glyph="B" data-command="bold"></button>' +
        '<button type="button" class="vw-button" tabindex="-1" title="Heading 2" aria-label="Heading 2" aria-pressed="false" aria-disabled="false" data-glyph="H2" data-command="heading" data-level="2"></button>',
    )
  })

  it('links the toolbar to the editor root id and keeps an existing id', () => {
    const { editor, wrapper } = mountToolbar()
    expect(editor.root.id).not.toBe('')
    expect(wrapper.get('[role=toolbar]').attributes('aria-controls')).toBe(editor.root.id)

    const element = document.body.appendChild(document.createElement('div'))
    element.id = 'body-editor'
    const own = createEditor({ element, modules: [bold()] })
    const second = mount(EditorToolbar, { props: { editor: own } })
    expect(second.get('[role=toolbar]').attributes('aria-controls')).toBe('body-editor')
  })

  it('updates aria-pressed when the caret moves', async () => {
    const { editor, wrapper } = mountToolbar('<p><strong>ab</strong>cd</p><h2>title</h2>')
    expect(button(wrapper, 'Bold').getAttribute('aria-pressed')).toBe('false')
    expect(button(wrapper, 'Undo').hasAttribute('aria-pressed')).toBe(false)

    select(editor.root.querySelector('strong')?.firstChild as Text, 1)
    await selectionChange()
    expect(button(wrapper, 'Bold').getAttribute('aria-pressed')).toBe('true')
    expect(button(wrapper, 'Heading 2').getAttribute('aria-pressed')).toBe('false')

    select(editor.root.querySelector('h2')?.firstChild as Text, 2)
    await selectionChange()
    expect(button(wrapper, 'Bold').getAttribute('aria-pressed')).toBe('false')
    expect(button(wrapper, 'Heading 2').getAttribute('aria-pressed')).toBe('true')
    expect(button(wrapper, 'Heading 3').getAttribute('aria-pressed')).toBe('false')
  })

  it('clears aria-pressed when the focus leaves for an outside input and restores the caret', async () => {
    const { editor, wrapper } = mountToolbar('<ul><li>item</li></ul>')
    select(editor.root.querySelector('li')?.firstChild as Text, 2)
    await selectionChange()
    expect(button(wrapper, 'Bulleted list').getAttribute('aria-pressed')).toBe('true')

    const input = document.body.appendChild(document.createElement('input'))
    editor.root.dispatchEvent(new FocusEvent('blur', { relatedTarget: input }))
    await selectionChange()
    expect(button(wrapper, 'Bulleted list').getAttribute('aria-pressed')).toBe('false')
    expect(button(wrapper, 'Bulleted list').getAttribute('aria-disabled')).toBe('false')

    button(wrapper, 'Bulleted list').click()
    expect(editor.getHTML()).toBe('<p>item</p>')
  })

  it('runs the command on click and keeps the editor selection on mousedown', async () => {
    const { editor, wrapper } = mountToolbar()
    selectText(editor, 0, 2)
    const mousedown = dispatch(button(wrapper, 'Bold'), 'mousedown')
    expect(mousedown.defaultPrevented).toBe(true)
    button(wrapper, 'Bold').click()
    await nextTick()
    expect(editor.getHTML()).toBe('<p><strong>ab</strong>c</p>')
    expect(button(wrapper, 'Bold').getAttribute('aria-pressed')).toBe('true')
  })

  it('applies heading, list and history commands with their arguments', async () => {
    const { editor, wrapper } = mountToolbar()
    selectText(editor, 1, 1)
    button(wrapper, 'Heading 3').click()
    expect(editor.getHTML()).toBe('<h3>abc</h3>')
    button(wrapper, 'Bulleted list').click()
    expect(editor.getHTML()).toBe('<ul><li>abc</li></ul>')
    await nextTick()
    expect(button(wrapper, 'Undo').getAttribute('aria-disabled')).toBe('false')
    button(wrapper, 'Undo').click()
    expect(editor.getHTML()).toBe('<h3>abc</h3>')
    button(wrapper, 'Redo').click()
    expect(editor.getHTML()).toBe('<ul><li>abc</li></ul>')
  })

  it('marks unavailable commands aria-disabled and ignores clicks on them', async () => {
    const { editor, wrapper } = mountToolbar()
    expect(button(wrapper, 'Undo').getAttribute('aria-disabled')).toBe('true')
    expect(button(wrapper, 'Bold').getAttribute('aria-disabled')).toBe('false')

    editor.setReadonly(true)
    await nextTick()
    for (const element of buttons(wrapper)) {
      expect(element.getAttribute('aria-disabled')).toBe('true')
    }
    selectText(editor, 0, 2)
    button(wrapper, 'Bold').click()
    expect(editor.getHTML()).toBe('<p>abc</p>')
  })

  it('restores the last editor selection when it left the editor', async () => {
    const { editor, wrapper } = mountToolbar()
    selectText(editor, 0, 2)
    await selectionChange()
    document.getSelection()?.removeAllRanges()
    button(wrapper, 'Italic').click()
    expect(editor.getHTML()).toBe('<p><em>ab</em>c</p>')
  })

  it('keeps the remembered selection when a later event has none', async () => {
    const { editor, wrapper } = mountToolbar()
    selectText(editor, 1, 3)
    await selectionChange()
    document.getSelection()?.removeAllRanges()
    keyDown(editor, { key: 'Shift' })
    button(wrapper, 'Underline').click()
    expect(editor.getHTML()).toBe('<p>a<u>bc</u></p>')
  })

  describe('keyboard', () => {
    it('has one tab stop and moves it with arrows, Home and End', async () => {
      const { wrapper } = mountToolbar()
      const toolbar = wrapper.get('[role=toolbar]').element
      const tabStops = (): string[] =>
        buttons(wrapper)
          .filter((element) => element.tabIndex === 0)
          .map((element) => element.getAttribute('aria-label') as string)
      expect(tabStops()).toEqual(['Bold'])

      const moves: [string, string][] = [
        ['ArrowRight', 'Italic'],
        ['ArrowLeft', 'Bold'],
        ['ArrowLeft', 'Redo'],
        ['ArrowRight', 'Bold'],
        ['End', 'Redo'],
        ['Home', 'Bold'],
      ]
      for (const [key, label] of moves) {
        const event = pressOn(
          document.activeElement === document.body ? toolbar : (document.activeElement as Element),
          key,
        )
        expect(event.defaultPrevented).toBe(true)
        await nextTick()
        expect(document.activeElement?.getAttribute('aria-label')).toBe(label)
        expect(tabStops()).toEqual([label])
      }
      expect(pressOn(toolbar, 'a').defaultPrevented).toBe(false)
    })

    it('moves the tab stop to a button that gets focus', async () => {
      const { wrapper } = mountToolbar()
      button(wrapper, 'Underline').focus()
      await nextTick()
      expect(button(wrapper, 'Underline').tabIndex).toBe(0)
      expect(button(wrapper, 'Bold').tabIndex).toBe(-1)
    })

    it('focuses the toolbar on Alt+F10 in the editor and returns on Escape', async () => {
      const { editor, wrapper } = mountToolbar()
      button(wrapper, 'Italic').focus()
      await nextTick()
      ;(document.activeElement as HTMLElement).blur()
      const text = selectText(editor, 1, 2)

      expect(keyDown(editor, { key: 'F10' }).defaultPrevented).toBe(false)
      const altF10 = keyDown(editor, { key: 'F10', altKey: true })
      expect(altF10.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(button(wrapper, 'Italic'))

      document.getSelection()?.removeAllRanges()
      const focus = vi.spyOn(editor, 'focus')
      const escape = pressOn(button(wrapper, 'Italic'), 'Escape')
      expect(escape.defaultPrevented).toBe(true)
      expect(focus).toHaveBeenCalledOnce()
      const range = editor.selection.range() as Range
      expect([range.startContainer, range.startOffset, range.endOffset]).toEqual([text, 1, 2])
    })

    it('leaves Alt+F10 to the browser when the toolbar has no buttons', () => {
      const { editor, wrapper } = mountToolbar('<p>abc</p>', [])
      expect(buttons(wrapper)).toEqual([])
      expect(keyDown(editor, { key: 'F10', altKey: true }).defaultPrevented).toBe(false)
    })

    it('keeps Mod-k for the editor when there is no link command', () => {
      const { editor } = mountToolbar('<p>abc</p>', [bold()])
      selectText(editor, 0, 2)
      expect(keyDown(editor, { key: 'k', ctrlKey: true }).defaultPrevented).toBe(false)
    })

    it('stops listening when the editor changes', async () => {
      const element = document.body.appendChild(document.createElement('div'))
      const first = createEditor({ element, modules: [bold()] })
      const editor = shallowRef<Editor | null>(first)
      const wrapper = mount(
        defineComponent({ setup: () => () => h(EditorToolbar, { editor: editor.value }) }),
        { attachTo: document.body },
      )
      editor.value = null
      await nextTick()
      expect(wrapper.find('[role=toolbar]').exists()).toBe(false)
      expect(keyDown(first, { key: 'F10', altKey: true }).defaultPrevented).toBe(false)
    })
  })
})
