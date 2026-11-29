import { afterEach, describe, expect, it } from 'vitest'
import type { Editor, Module } from '../../../core/types.js'
import { bold } from '../../../modules/bold.js'
import { clearFormat, type ClearFormatOptions } from '../../../modules/clear-format.js'
import { heading } from '../../../modules/heading.js'
import { history } from '../../../modules/history.js'
import { italic } from '../../../modules/italic.js'
import { link } from '../../../modules/link.js'
import { lists } from '../../../modules/lists.js'
import { underline } from '../../../modules/underline.js'
import { mountEditor, select, selectedText, textOf } from '../../core/helpers.js'

afterEach(() => {
  document.body.replaceChildren()
})

const editorWith = (content: string, options?: ClearFormatOptions, extra: Module[] = []): Editor =>
  mountEditor({
    content,
    modules: [
      bold(),
      italic(),
      underline(),
      link(),
      heading(),
      lists(),
      clearFormat(options),
      ...extra,
    ],
  })

const selectAll = (editor: Editor): void => {
  const range = document.createRange()
  range.selectNodeContents(editor.root)
  document.getSelection()?.removeAllRanges()
  document.getSelection()?.addRange(range)
}

describe('clearFormat module', () => {
  it('declares only the command: no tags, keys or input types', () => {
    const module = clearFormat()
    expect(module.name).toBe('clearFormat')
    expect(module.schema).toBeUndefined()
    expect(module.keys).toBeUndefined()
    expect(module.inputTypes).toBeUndefined()
    expect(Object.keys(module.commands ?? {})).toEqual(['clearFormat'])
    expect(mountEditor({ modules: [clearFormat()] }).commands).toEqual(['clearFormat'])
  })

  it('removes every mark around the selected text', () => {
    const editor = editorWith('<p><strong>bold <em>both <u>all</u></em></strong> plain</p>')
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p>bold both all plain</p>')
  })

  it('clears only the selected part of a mark and keeps the selection', () => {
    const editor = editorWith('<p><strong>abcdef</strong></p>')
    const text = textOf(editor, [0, 0, 0])
    select(text, 2, text, 4)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p><strong>ab</strong>cd<strong>ef</strong></p>')
    expect(selectedText()).toBe('cd')
  })

  it('clears nested marks of the selected part and leaves the rest marked', () => {
    const editor = editorWith('<p><strong>ab<em>cdef</em></strong></p>')
    const text = textOf(editor, [0, 0, 1, 0])
    select(text, 1, text, 3)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe(
      '<p><strong>ab<em>c</em></strong>de<strong><em>f</em></strong></p>',
    )
    expect(selectedText()).toBe('de')
  })

  it('clears marks across paragraphs, headings and list items without changing the blocks', () => {
    const editor = editorWith(
      '<h2><em>Title</em></h2><p>a <strong>b</strong></p><ul><li><u>item</u></li></ul>',
    )
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<h2>Title</h2><p>a b</p><ul><li>item</li></ul>')
  })

  it('keeps links by default and clears the marks inside and around them', () => {
    const editor = editorWith(
      '<p><strong>see <a href="https://example.com"><em>the docs</em></a></strong></p>',
    )
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe(
      '<p>see <a href="https://example.com" rel="noopener noreferrer nofollow">the docs</a></p>',
    )
  })

  it('removes links too with keep: []', () => {
    const editor = editorWith('<p><a href="https://example.com"><strong>docs</strong></a></p>', {
      keep: [],
    })
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p>docs</p>')
  })

  it('keeps the marks listed in keep', () => {
    const editor = editorWith('<p><strong><em>ab</em></strong></p>', { keep: ['strong'] })
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p><strong>ab</strong></p>')
  })

  it('removes the mark an empty line kept', () => {
    const editor = editorWith('<p>a</p><p><strong><br></strong></p><p>b</p>')
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p>a</p><p><br></p><p>b</p>')
  })

  it('removes the mark the lift leaves around a selected line break', () => {
    const editor = editorWith('<p><strong>a<br>b</strong></p>')
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<p>a<br>b</p>')
  })

  it('removes the mark around a selected line break also when the selection ends in the text', () => {
    const editor = editorWith('<h2><em>a<br>b<br></em>c</h2>')
    select(textOf(editor, [0, 0, 0]), 0, textOf(editor, [0, 0, 2]), 1)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.getHTML()).toBe('<h2>a<br>b<em><br></em>c</h2>')
    expect(selectedText()).toBe('ab')
  })

  it('removes the mark of a selected empty line that holds no text', () => {
    const editor = editorWith('<p><strong><br></strong></p>')
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(true)
    expect(editor.root.innerHTML).toBe('<p><br></p>')
    expect(editor.selection.range()).not.toBeNull()
  })

  it('does nothing and returns false when the selection has no marks', () => {
    const editor = editorWith('<p>plain <a href="https://example.com">link</a></p>')
    const updates: string[] = []
    editor.on('update', () => updates.push(editor.getHTML()))
    selectAll(editor)
    expect(editor.exec('clearFormat')).toBe(false)
    expect(updates).toEqual([])
  })

  it('is disabled at a collapsed caret and enabled for a range or without a selection', () => {
    const editor = editorWith('<p><strong>ab</strong></p>')
    document.getSelection()?.removeAllRanges()
    expect(editor.can('clearFormat')).toBe(true)
    const text = textOf(editor, [0, 0, 0])
    select(text, 1)
    expect(editor.can('clearFormat')).toBe(false)
    expect(editor.exec('clearFormat')).toBe(false)
    expect(editor.getHTML()).toBe('<p><strong>ab</strong></p>')
    select(text, 0, text, 2)
    expect(editor.can('clearFormat')).toBe(true)
    expect(editor.isActive('clearFormat')).toBe(false)
  })

  it('does nothing without a selection in the editor', () => {
    const editor = editorWith('<p><strong>ab</strong></p>')
    document.getSelection()?.removeAllRanges()
    expect(editor.exec('clearFormat')).toBe(false)
    expect(editor.getHTML()).toBe('<p><strong>ab</strong></p>')
  })

  it('is blocked in readonly mode', () => {
    const editor = editorWith('<p><strong>ab</strong></p>')
    selectAll(editor)
    editor.setReadonly(true)
    expect(editor.can('clearFormat')).toBe(false)
    expect(editor.exec('clearFormat')).toBe(false)
    expect(editor.getHTML()).toBe('<p><strong>ab</strong></p>')
  })

  it('is one undo step', () => {
    const editor = editorWith('<p><strong>a<em>b</em></strong></p>', undefined, [history()])
    selectAll(editor)
    editor.exec('clearFormat')
    expect(editor.getHTML()).toBe('<p>ab</p>')
    expect(editor.exec('undo')).toBe(true)
    expect(editor.getHTML()).toBe('<p><strong>a<em>b</em></strong></p>')
  })

  it('leaves content outside the editor untouched', () => {
    const editor = editorWith('<p><strong>in</strong></p>')
    const outside = document.body.appendChild(document.createElement('p'))
    outside.innerHTML = '<strong>out</strong>'
    document
      .getSelection()
      ?.setBaseAndExtent(textOf(editor, [0, 0, 0]), 0, outside.firstChild?.firstChild as Text, 3)
    expect(editor.exec('clearFormat')).toBe(false)
    expect(outside.innerHTML).toBe('<strong>out</strong>')
    expect(editor.getHTML()).toBe('<p><strong>in</strong></p>')
  })
})
