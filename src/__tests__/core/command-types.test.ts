import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import type { CommandArg, CommandArgs, CommandName } from '../../core/types.js'
import { bold } from '../../modules/bold.js'
import { heading, type HeadingLevel } from '../../modules/heading.js'
import { italic } from '../../modules/italic.js'
import { mountEditor, select } from './helpers.js'

const mountWithSelection = (): ReturnType<typeof mountEditor> => {
  const editor = mountEditor({ content: '<p>abc</p>', modules: [bold(), italic(), heading()] })
  const text = editor.root.firstChild?.firstChild as Text
  select(text, 0, text, 3)
  return editor
}

describe('command types', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('keeps the arguments of one named command strict', () => {
    const editor = mountWithSelection()
    expectTypeOf<CommandArgs<'bold'>>().toEqualTypeOf<[]>()
    expectTypeOf<CommandArgs<'heading'>>().toEqualTypeOf<[HeadingLevel]>()
    expect(editor.exec('bold')).toBe(true)
    expect(editor.exec('heading', 2)).toBe(true)
    // @ts-expect-error -- not a command
    expect(editor.exec('nope')).toBe(false)
    // @ts-expect-error -- heading needs a level
    expect(editor.exec('heading')).toBe(false)
    // @ts-expect-error -- 7 is not a heading level
    expect(editor.exec('heading', 7)).toBe(false)
    // @ts-expect-error -- bold takes no argument
    expect(editor.exec('bold', 2)).toBe(true)
  })

  it('runs a command held in a CommandName variable without a cast', () => {
    const editor = mountWithSelection()
    const items: readonly { command: CommandName; arg?: CommandArg }[] = [
      { command: 'heading', arg: 3 },
      { command: 'italic' },
    ]
    expect(items.map(({ command, arg }) => editor.exec(command, arg))).toEqual([true, true])
    expect(editor.getHTML()).toBe('<h3><em>abc</em></h3>')
  })

  it('makes the argument of a command union optional and typed by its members', () => {
    const editor = mountWithSelection()
    const marks: ('bold' | 'italic')[] = ['bold', 'italic']
    const blocks: ('bold' | 'heading')[] = ['heading']
    const level: HeadingLevel | undefined = 2
    expectTypeOf<CommandArgs<'bold' | 'italic'>>().toEqualTypeOf<[arg?: undefined]>()
    expectTypeOf<CommandArgs<'bold' | 'heading'>>().toEqualTypeOf<
      [arg?: HeadingLevel | undefined]
    >()
    expectTypeOf<CommandArg<'heading'>>().toEqualTypeOf<HeadingLevel>()
    expect(marks.map((command) => editor.exec(command))).toEqual([true, true])
    expect(blocks.map((command) => editor.exec(command, level))).toEqual([true])
    // @ts-expect-error -- a string is no argument of bold or heading
    expect(blocks.map((command) => editor.exec(command, 'x'))).toEqual([false])
    expect(editor.getHTML()).toBe('<h2><strong><em>abc</em></strong></h2>')
  })
})
