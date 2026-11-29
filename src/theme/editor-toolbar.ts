import {
  computed,
  defineComponent,
  h,
  shallowRef,
  toRef,
  useId,
  watchEffect,
  watchPostEffect,
  type PropType,
  type SlotsType,
  type VNode,
  type VNodeChild,
} from 'vue'
import { keyOf } from '../core/keys.js'
import type { CommandArg, CommandName, Editor, SelectionPath } from '../core/types.js'
import type { HeadingLevel } from '../modules/heading.js'
import { useEditorState } from '../vue/use-editor-state.js'
import { LinkPopover } from './link-popover.js'
import { defaultMessages, type EditorMessages } from './messages.js'

export interface ToolbarItem {
  readonly command: CommandName
  readonly glyph: string
  readonly level?: HeadingLevel
  readonly arg?: CommandArg
  readonly label?: string
}

export interface ToolbarButtonSlotProps {
  readonly item: ToolbarItem
  readonly label: string
  readonly pressed: boolean | undefined
  readonly disabled: boolean
  readonly run: () => void
  readonly attrs: Readonly<Record<string, unknown>>
}

const UNPRESSABLE = ['undo', 'redo', 'indentList', 'outdentList', 'clearFormat']

const argOf = ({ arg, level }: ToolbarItem): CommandArg => arg ?? level

export const defaultToolbarItems: readonly ToolbarItem[] = [
  { command: 'bold', glyph: 'B' },
  { command: 'italic', glyph: 'I' },
  { command: 'underline', glyph: 'U' },
  { command: 'clearFormat', glyph: 'Tx' },
  ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
    command: 'heading' as const,
    glyph: `H${String(level)}`,
    level,
  })),
  { command: 'bulletList', glyph: '•' },
  { command: 'orderedList', glyph: '1.' },
  { command: 'outdentList', glyph: '⇤' },
  { command: 'indentList', glyph: '⇥' },
  { command: 'textAlign', glyph: 'L', arg: 'left' },
  { command: 'textAlign', glyph: 'C', arg: 'center' },
  { command: 'textAlign', glyph: 'R', arg: 'right' },
  { command: 'textAlign', glyph: 'J', arg: 'justify' },
  { command: 'link', glyph: '↗' },
  { command: 'undo', glyph: '↶' },
  { command: 'redo', glyph: '↷' },
]

export const EditorToolbar = defineComponent({
  name: 'EditorToolbar',
  props: {
    /** Editor controlled by the toolbar, buttons appear only for its commands */
    editor: { type: Object as PropType<Editor | null>, default: null },
    /** Overrides for the default labels */
    messages: { type: Object as PropType<Partial<EditorMessages>>, default: undefined },
    /** Buttons and their order, defaultToolbarItems when unset */
    items: { type: Array as PropType<readonly ToolbarItem[]>, default: undefined },
  },
  slots: Object as SlotsType<{
    icon?: (item: ToolbarItem) => VNode[]
    button?: (props: ToolbarButtonSlotProps) => VNode[]
  }>,
  setup(props, { slots }) {
    const labels = computed(() => ({ ...defaultMessages, ...props.messages }))
    const bar = shallowRef<HTMLElement | null>(null)
    const active = shallowRef(0)
    const linkOpen = shallowRef(false)
    const fallbackId = useId()
    let lastPath: SelectionPath | null = null

    const items = computed(() =>
      (props.items ?? defaultToolbarItems).filter(
        ({ command, level }) =>
          props.editor?.commands.includes(command) &&
          (!level || props.editor.schema.tags.has(`h${String(level)}`)),
      ),
    )

    const state = useEditorState(toRef(props, 'editor'), (editor) =>
      items.value.map((item) => [
        UNPRESSABLE.includes(item.command) ? undefined : editor.isActive(item.command, argOf(item)),
        editor.can(item.command),
      ]),
    )

    const tabStop = (): number => Math.min(active.value, items.value.length - 1)

    const buttonElements = (): HTMLElement[] => [
      ...(bar.value?.querySelectorAll<HTMLElement>('[data-command]') ?? []),
    ]

    const focusButton = (index: number, step = 1): void => {
      const buttons = buttonElements()
      const count = buttons.length
      for (let offset = 0; offset < count; offset++) {
        const button = buttons[(((index + offset * step) % count) + count) % count] as HTMLElement
        button.focus()
        if (button.ownerDocument.activeElement === button) {
          break
        }
      }
    }

    const run = (editor: Editor, index: number): void => {
      const item = items.value[index] as ToolbarItem
      const { command } = item
      if (!editor.selection.range()) {
        editor.selection.restore(lastPath)
      }
      if (editor.can(command)) {
        if (command === 'link') {
          linkOpen.value = true
        } else {
          editor.exec(command, argOf(item))
        }
      }
    }

    const onKeydown = (event: KeyboardEvent): void => {
      const editor = props.editor as Editor
      const key = keyOf(event)
      const target = (
        {
          arrowright: active.value + 1,
          arrowleft: active.value - 1,
          home: 0,
          end: -1,
        } as Partial<Record<string, number>>
      )[key]
      if (target !== undefined || key === 'escape') {
        event.preventDefault()
        if (target === undefined) {
          editor.selection.restore(lastPath)
          editor.focus()
        } else {
          focusButton(target, key === 'arrowleft' || key === 'end' ? -1 : 1)
        }
      }
    }

    watchEffect((onCleanup) => {
      const editor = props.editor
      active.value = 0
      if (editor) {
        editor.root.id ||= fallbackId
        const remember = (): void => {
          lastPath = editor.selection.save() ?? lastPath
        }
        const offs = [
          editor.on('selection', remember),
          editor.on('keydown', (_editor, event) => {
            remember()
            const key = keyOf(event as KeyboardEvent)
            const linkIndex = items.value.findIndex(({ command }) => command === 'link')
            if (key === 'Alt-f10' && items.value.length) {
              event?.preventDefault()
              focusButton(tabStop())
            } else if (key === 'Mod-k' && linkIndex >= 0) {
              event?.preventDefault()
              run(editor, linkIndex)
            }
          }),
        ]
        onCleanup(() => {
          for (const off of offs) {
            off()
          }
        })
      }
    })

    watchPostEffect(() => {
      const buttons = buttonElements()
      const focusable = buttons.findIndex((button) => !button.matches(':disabled'))
      if (state.value && focusable >= 0 && buttons[tabStop()]?.matches(':disabled')) {
        active.value = focusable
      }
    })

    return (): VNodeChild => {
      const editor = props.editor
      const stop = tabStop()
      return (
        editor &&
        h('div', { class: 'vw-toolbar' }, [
          h(
            'div',
            {
              ref: bar,
              role: 'toolbar',
              class: 'vw-toolbar-buttons',
              'aria-label': labels.value.toolbar,
              'aria-controls': editor.root.id,
              onKeydown,
            },
            items.value.map((item, index) => {
              const messages = labels.value as Partial<Record<string, string>>
              const argument = argOf(item)
              const label =
                item.label ??
                (typeof argument === 'string'
                  ? messages[item.command + argument.charAt(0).toUpperCase() + argument.slice(1)]
                  : undefined) ??
                (messages[item.command] ?? item.command).replace('{level}', String(argument))
              const pressed = state.value?.[index]?.[0]
              const disabled = !state.value?.[index]?.[1]
              const named = {
                tabindex: index === stop ? 0 : -1,
                title: label,
                'aria-label': label,
                'aria-pressed': pressed,
                'aria-disabled': disabled,
              }
              const hooks = {
                'data-command': item.command,
                'data-level': item.level,
                'data-arg': item.arg ?? undefined,
                onMousedown: (event: MouseEvent) => {
                  event.preventDefault()
                },
                onFocus: () => {
                  active.value = index
                },
              }
              const runItem = (): void => {
                run(editor, index)
              }
              return slots.button
                ? slots.button({
                    item,
                    label,
                    pressed,
                    disabled,
                    run: runItem,
                    attrs: { ...named, ...hooks },
                  })
                : h(
                    'button',
                    {
                      type: 'button',
                      class: 'vw-button',
                      ...named,
                      'data-glyph': item.glyph,
                      ...hooks,
                      onClick: runItem,
                    },
                    slots.icon?.(item),
                  )
            }),
          ),
          linkOpen.value &&
            h(LinkPopover, {
              editor,
              messages: labels.value,
              onClose: () => {
                linkOpen.value = false
              },
            }),
        ])
      )
    }
  },
})
