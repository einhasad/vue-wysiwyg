import { defineComponent, h, shallowRef } from 'vue'
import type { Editor } from '@einhasad-vue/vue-wysiwyg'
import { bold } from '@einhasad-vue/vue-wysiwyg/modules/bold'
import { heading } from '@einhasad-vue/vue-wysiwyg/modules/heading'
import { history } from '@einhasad-vue/vue-wysiwyg/modules/history'
import { italic } from '@einhasad-vue/vue-wysiwyg/modules/italic'
import { lists } from '@einhasad-vue/vue-wysiwyg/modules/lists'
import { EditorToolbar, type ToolbarButtonSlotProps } from '@einhasad-vue/vue-wysiwyg/theme'
import { WysiwygEditor } from '@einhasad-vue/vue-wysiwyg/vue'
import { OutputPane } from './output-pane.js'

const INITIAL_HTML =
  '<h2>Your buttons, the library toolbar</h2><p>These buttons are plain <strong>demo-button</strong> elements rendered by the page. Press Alt+F10 here, then use the arrow keys.</p>'

const ownButton = ({ item, attrs, run }: ToolbarButtonSlotProps): ReturnType<typeof h> =>
  h('button', { ...attrs, type: 'button', class: 'demo-button', onClick: run }, item.glyph)

export const CustomButtonDemo = defineComponent({
  name: 'CustomButtonDemo',
  props: {
    /** Theme class added to the editor */
    themeClass: { type: String, required: true },
  },
  setup(props) {
    const modules = [bold(), italic(), heading({ levels: [2] }), lists(), history()]
    const html = shallowRef(INITIAL_HTML)
    return () =>
      h('section', { class: 'demo-section', 'aria-labelledby': 'own-buttons-title' }, [
        h('h2', { id: 'own-buttons-title' }, 'Library toolbar with your own buttons'),
        h(
          'p',
          'The #button slot of EditorToolbar renders any button element or component of your design system. The toolbar keeps the pressed and disabled state, one tab stop with arrow keys, Alt+F10 and the editor selection.',
        ),
        h(
          WysiwygEditor,
          {
            class: ['vw-editor', props.themeClass],
            modelValue: html.value,
            'onUpdate:modelValue': (value: string) => {
              html.value = value
            },
            label: 'Own buttons editor',
            modules,
          },
          {
            toolbar: ({ editor }: { editor: Editor }) =>
              h(
                EditorToolbar,
                { editor, messages: { toolbar: 'Own buttons' } },
                { button: ownButton },
              ),
          },
        ),
        h('div', { class: 'demo-panes' }, [
          h(OutputPane, {
            title: 'HTML (v-model)',
            content: html.value,
            testid: 'own-buttons-html-output',
          }),
        ]),
      ])
  },
})
