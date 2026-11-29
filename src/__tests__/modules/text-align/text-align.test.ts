import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import type { CommandArgs, Editor, Module } from '../../../core/types.js'
import { bold } from '../../../modules/bold.js'
import { clearFormat } from '../../../modules/clear-format.js'
import { heading } from '../../../modules/heading.js'
import { history } from '../../../modules/history.js'
import { lists } from '../../../modules/lists.js'
import { htmlToMd, markdownFormat } from '../../../markdown/index.js'
import { paste } from '../../../modules/paste.js'
import { textAlign, type TextAlignment } from '../../../modules/text-align.js'
import { createSchema, sanitize } from '../../../sanitize/index.js'
import { dispatch, mountEditor, select, textOf, transfer } from '../../core/helpers.js'

afterEach(() => {
  document.body.replaceChildren()
})

const STORED_TINYMCE =
  '<h2 style="text-align:left">Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'
const STORED_WITHOUT_STYLE =
  '<h2>Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'

const base = (): Module[] => [bold(), heading({ levels: [2, 3] }), lists()]

const alignedEditor = (content: string, extra: Module[] = []): Editor =>
  mountEditor({ content, modules: [...base(), textAlign(), ...extra] })

const typeAtEnd = (editor: Editor, text: Text, value: string): void => {
  text.data += value
  document.getSelection()?.collapse(text, text.length)
  dispatch(editor.root, 'input')
}

const selectAll = (editor: Editor): void => {
  const range = document.createRange()
  range.selectNodeContents(editor.root)
  document.getSelection()?.removeAllRanges()
  document.getSelection()?.addRange(range)
}

describe('textAlign module', () => {
  it('declares the command and the fixed text-align values, no tags of its own', () => {
    const module = textAlign()
    expect(module.name).toBe('textAlign')
    expect(module.schema).toEqual({
      lineStyles: { 'text-align': ['left', 'center', 'right', 'justify'] },
    })
    expect(Object.keys(module.commands ?? {})).toEqual(['textAlign'])
    expect(module.keys).toBeUndefined()
    expectTypeOf<CommandArgs<'textAlign'>>().toEqualTypeOf<[TextAlignment]>()
    expectTypeOf<TextAlignment>().toEqualTypeOf<'left' | 'center' | 'right' | 'justify'>()
  })

  describe('stored content', () => {
    it('without the module the stored TinyMCE payload loads as in 0.2.0: the style is dropped', () => {
      const editor = mountEditor({ content: STORED_TINYMCE, modules: base() })
      expect(editor.getHTML()).toBe(STORED_WITHOUT_STYLE)
    })

    it('without the module content saved without styles round-trips byte-identical', () => {
      const editor = mountEditor({ content: STORED_WITHOUT_STYLE, modules: base() })
      expect(editor.getHTML()).toBe(STORED_WITHOUT_STYLE)
    })

    it('with the module content saved without styles round-trips byte-identical', () => {
      expect(alignedEditor(STORED_WITHOUT_STYLE).getHTML()).toBe(STORED_WITHOUT_STYLE)
    })

    it('with the module the stored TinyMCE payload loads byte-identical', () => {
      const editor = alignedEditor(STORED_TINYMCE)
      expect(editor.getHTML()).toBe(STORED_TINYMCE)
      expect(editor.getValue()).toBe(STORED_TINYMCE)
    })

    it('keeps the alignment of the stored payload through an edit and a save', () => {
      const editor = alignedEditor(STORED_TINYMCE)
      typeAtEnd(editor, editor.root.querySelector('h2')?.firstChild as Text, ' deal')
      typeAtEnd(editor, editor.root.querySelector('strong')?.firstChild as Text, ' and tires')
      const saved = editor.getHTML()
      expect(saved).toBe(
        '<h2 style="text-align:left">Package deal</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels and tires</strong></li></ul>',
      )
      const reloaded = alignedEditor(saved)
      expect(reloaded.getHTML()).toBe(saved)
      expect(sanitize(saved, { schema: reloaded.schema })).toBe(saved)
    })

    it('keeps the alignment of the stored payload through setHTML, undo and redo', () => {
      const editor = alignedEditor('<p>start</p>', [history()])
      editor.setHTML(STORED_TINYMCE, { history: true })
      expect(editor.getHTML()).toBe(STORED_TINYMCE)
      editor.exec('undo')
      expect(editor.getHTML()).toBe('<p>start</p>')
      editor.exec('redo')
      expect(editor.getHTML()).toBe(STORED_TINYMCE)
    })

    it('writes the TinyMCE spelling with space and semicolon in the one fixed form, then stays stable', () => {
      const editor = alignedEditor(
        '<p style="text-align: center;">a</p><p style="text-align: right; color: red;">b</p>',
      )
      const saved = editor.getHTML()
      expect(saved).toBe('<p style="text-align:center">a</p><p style="text-align:right">b</p>')
      expect(alignedEditor(saved).getHTML()).toBe(saved)
    })

    it('renders stored aligned HTML with the schema of the modules', () => {
      const schema = createSchema([...base(), textAlign()])
      expect(sanitize(STORED_TINYMCE, { schema })).toBe(STORED_TINYMCE)
      expect(sanitize(STORED_TINYMCE, { schema: createSchema(base()) })).toBe(STORED_WITHOUT_STYLE)
    })
  })

  describe('command', () => {
    it.each(['left', 'center', 'right', 'justify'] as const)(
      'aligns the block at the caret %s',
      (alignment) => {
        const editor = alignedEditor('<p>one</p><p>two</p>')
        select(textOf(editor, [1, 0]), 1)
        expect(editor.isActive('textAlign', alignment)).toBe(false)
        expect(editor.exec('textAlign', alignment)).toBe(true)
        expect(editor.getHTML()).toBe(`<p>one</p><p style="text-align:${alignment}">two</p>`)
        expect(editor.isActive('textAlign', alignment)).toBe(true)
      },
    )

    it('aligns every selected paragraph, heading and list item and keeps the selection', () => {
      const editor = alignedEditor('<h2>a</h2><p>b</p><ul><li>c</li><li>d</li></ul><p>e</p>')
      select(
        textOf(editor, [0, 0]),
        0,
        editor.root.querySelectorAll('li')[0]?.firstChild as Text,
        1,
      )
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe(
        '<h2 style="text-align:center">a</h2><p style="text-align:center">b</p><ul><li style="text-align:center">c</li><li>d</li></ul><p>e</p>',
      )
      expect(document.getSelection()?.toString().replace(/\s+/g, '')).toBe('abc')
    })

    it('replaces another alignment', () => {
      const editor = alignedEditor('<p style="text-align:left">a</p>')
      select(textOf(editor, [0, 0]), 1)
      expect(editor.isActive('textAlign', 'left')).toBe(true)
      expect(editor.isActive('textAlign', 'right')).toBe(false)
      expect(editor.exec('textAlign', 'right')).toBe(true)
      expect(editor.getHTML()).toBe('<p style="text-align:right">a</p>')
    })

    it('removes the alignment when every selected line already has it', () => {
      const editor = alignedEditor(
        '<p style="text-align:center">a</p><p style="text-align:center">b</p>',
      )
      selectAll(editor)
      expect(editor.isActive('textAlign', 'center')).toBe(true)
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe('<p>a</p><p>b</p>')
      expect(editor.isActive('textAlign', 'center')).toBe(false)
    })

    it('aligns all lines when only some have the alignment', () => {
      const editor = alignedEditor('<p style="text-align:center">a</p><p>b</p>')
      selectAll(editor)
      expect(editor.isActive('textAlign', 'center')).toBe(false)
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe(
        '<p style="text-align:center">a</p><p style="text-align:center">b</p>',
      )
    })

    it.each([
      'start',
      'CENTER',
      'center;color:red',
      'center" onclick="alert(1)',
      '',
      null,
      undefined,
      7,
    ])('rejects the argument %j and changes nothing', (argument) => {
      const editor = alignedEditor('<p>a</p>')
      select(textOf(editor, [0, 0]), 1)
      expect(editor.exec('textAlign', argument as TextAlignment)).toBe(false)
      expect(editor.root.innerHTML).toBe('<p>a</p>')
      expect(editor.isActive('textAlign', argument as TextAlignment)).toBe(false)
    })

    it('does nothing without a selection in the editor and stays enabled for the toolbar', () => {
      const editor = alignedEditor('<p>a</p>')
      document.getSelection()?.removeAllRanges()
      expect(editor.can('textAlign')).toBe(true)
      expect(editor.exec('textAlign', 'center')).toBe(false)
      expect(editor.isActive('textAlign', 'center')).toBe(false)
      expect(editor.getHTML()).toBe('<p>a</p>')
    })

    it('is blocked in readonly mode', () => {
      const editor = alignedEditor('<p>a</p>')
      select(textOf(editor, [0, 0]), 1)
      editor.setReadonly(true)
      expect(editor.can('textAlign')).toBe(false)
      expect(editor.exec('textAlign', 'center')).toBe(false)
      expect(editor.getHTML()).toBe('<p>a</p>')
    })

    it('is one undo step', () => {
      const editor = alignedEditor('<p>a</p><p>b</p>', [history()])
      selectAll(editor)
      editor.exec('textAlign', 'right')
      expect(editor.exec('undo')).toBe(true)
      expect(editor.getHTML()).toBe('<p>a</p><p>b</p>')
      expect(editor.exec('redo')).toBe(true)
      expect(editor.getHTML()).toBe(
        '<p style="text-align:right">a</p><p style="text-align:right">b</p>',
      )
    })
  })

  describe('with other modules', () => {
    it('keeps the alignment when a paragraph becomes a heading and back', () => {
      const editor = alignedEditor('<p style="text-align:center">a</p>')
      select(textOf(editor, [0, 0]), 1)
      editor.exec('heading', 2)
      expect(editor.getHTML()).toBe('<h2 style="text-align:center">a</h2>')
      editor.exec('heading', 2)
      expect(editor.getHTML()).toBe('<p style="text-align:center">a</p>')
    })

    it('keeps the alignment when a paragraph becomes a list item and back', () => {
      const editor = alignedEditor('<p style="text-align:right">a</p>')
      select(textOf(editor, [0, 0]), 1)
      editor.exec('bulletList')
      expect(editor.getHTML()).toBe('<ul><li style="text-align:right">a</li></ul>')
      editor.exec('orderedList')
      expect(editor.getHTML()).toBe('<ol><li style="text-align:right">a</li></ol>')
      editor.exec('orderedList')
      expect(editor.getHTML()).toBe('<p style="text-align:right">a</p>')
    })

    it('does not carry other attributes over when a block is retagged', () => {
      const editor = alignedEditor('<p style="text-align:center">a</p>')
      const paragraph = editor.root.firstChild as Element
      paragraph.setAttribute('onclick', 'alert(1)')
      paragraph.setAttribute('style', 'text-align:center;color:red')
      select(textOf(editor, [0, 0]), 1)
      editor.exec('heading', 3)
      expect(editor.root.innerHTML).toBe('<h3 style="text-align:center">a</h3>')
    })

    it('heading and list commands are unchanged without the module', () => {
      const editor = mountEditor({ content: '<p>a</p>', modules: base() })
      select(textOf(editor, [0, 0]), 1)
      editor.exec('heading', 2)
      expect(editor.root.innerHTML).toBe('<h2>a</h2>')
      editor.exec('bulletList')
      expect(editor.root.innerHTML).toBe('<ul><li>a</li></ul>')
    })

    it('leaves a line style of another module in place', () => {
      const direction: Module = {
        name: 'direction',
        schema: { lineStyles: { direction: ['ltr', 'rtl'] } },
      }
      const editor = alignedEditor('<p style="direction: rtl; text-align: left">a</p><p>b</p>', [
        direction,
      ])
      expect(editor.getHTML()).toBe('<p style="text-align:left;direction:rtl">a</p><p>b</p>')
      selectAll(editor)
      expect(editor.isActive('textAlign', 'left')).toBe(false)
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe(
        '<p style="text-align:center;direction:rtl">a</p><p style="text-align:center">b</p>',
      )
      expect(editor.isActive('textAlign', 'center')).toBe(true)
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe('<p style="direction:rtl">a</p><p>b</p>')
    })

    it('clearFormat removes the marks and leaves the alignment', () => {
      const editor = alignedEditor('<p style="text-align:center"><strong>a</strong></p>', [
        clearFormat(),
      ])
      selectAll(editor)
      expect(editor.exec('clearFormat')).toBe(true)
      expect(editor.getHTML()).toBe('<p style="text-align:center">a</p>')
    })

    it('keeps a fixed alignment of pasted blocks and drops every other pasted style', () => {
      const editor = alignedEditor('<p>x</p>', [paste()])
      select(textOf(editor, [0, 0]), 1)
      dispatch(editor.root, 'paste', {
        clipboardData: transfer({
          'text/html':
            '<p style="text-align: center; color: red; background: url(javascript:alert(1))">one</p><p style="text-align: start">two</p>',
        }),
      })
      expect(editor.getHTML()).toBe('<p>x</p><p style="text-align:center">one</p><p>two</p>')
    })

    it('drops pasted alignment without the module', () => {
      const editor = mountEditor({ content: '<p>x</p>', modules: [...base(), paste()] })
      select(textOf(editor, [0, 0]), 1)
      dispatch(editor.root, 'paste', {
        clipboardData: transfer({
          'text/html': '<p style="text-align: center">one</p><p>two</p>',
        }),
      })
      expect(editor.getHTML()).toBe('<p>x</p><p>one</p><p>two</p>')
    })

    it('has no Markdown form: the alignment is not written to a Markdown value', () => {
      expect(
        htmlToMd('<h2 style="text-align:center">Title</h2><p style="text-align:right">a</p>'),
      ).toBe('## Title\n\na')
      const editor = mountEditor({
        content: 'a',
        format: markdownFormat,
        modules: [...base(), textAlign()],
      })
      select(textOf(editor, [0, 0]), 1)
      expect(editor.exec('textAlign', 'center')).toBe(true)
      expect(editor.getHTML()).toBe('<p style="text-align:center">a</p>')
      expect(editor.getValue()).toBe('a')
    })

    it('removes a style that script wrote into the live editor outside the fixed values', () => {
      const editor = alignedEditor('<p>a</p>')
      const paragraph = (): HTMLElement => editor.root.firstChild as HTMLElement
      paragraph().setAttribute('style', 'text-align: center; position: fixed')
      dispatch(editor.root, 'input')
      expect(editor.root.innerHTML).toBe('<p style="text-align:center">a</p>')
      paragraph().setAttribute('style', 'position: fixed')
      dispatch(editor.root, 'input')
      expect(editor.root.innerHTML).toBe('<p>a</p>')
    })
  })
})
