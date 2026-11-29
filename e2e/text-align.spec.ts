import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

const STORED_TINYMCE =
  '<h2 style="text-align:left">Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'
const STORED_WITHOUT_STYLE =
  '<h2>Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'

const open = async (
  page: Page,
  content: string,
  modules = 'bold,heading,lists,history,text-align',
  extra = '',
): Promise<void> => {
  await page.goto(
    `/e2e/fixture-theme/index.html?modules=${modules}&content=${encodeURIComponent(content)}${extra}`,
  )
  await page.waitForSelector('body[data-ready=true]')
}

const editorBox = (page: Page): Locator => page.getByRole('textbox', { name: 'Editor' })
const tool = (page: Page, name: string): Locator =>
  page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name, exact: true })
const html = async (page: Page): Promise<string> => page.evaluate(() => window.editor.getHTML())
const model = (page: Page): Locator => page.locator('#model')
const caretAt = async (page: Page, selector: string, offset: number): Promise<void> => {
  await editorBox(page).focus()
  await page.evaluate(
    ({ target, position }) => {
      const text = window.editor.root.querySelector(target)?.firstChild as Text
      document.getSelection()?.collapse(text, Math.min(position, text.length))
    },
    { target: selector, position: offset },
  )
}
const caretAtEnd = async (page: Page, selector: string): Promise<void> =>
  caretAt(page, selector, Number.MAX_SAFE_INTEGER)

test.describe('stored alignment', () => {
  test('the stored TinyMCE payload keeps its alignment through load, edit and save', async ({
    page,
  }) => {
    await open(page, STORED_TINYMCE)
    expect(await html(page)).toBe(STORED_TINYMCE)
    await expect(editorBox(page).locator('h2')).toHaveCSS('text-align', 'left')
    await caretAtEnd(page, 'strong')
    await page.keyboard.type(' and tires')
    await expect(model(page)).toHaveText(
      '<h2 style="text-align:left">Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels and tires</strong></li></ul>',
    )
  })

  test('without the module the same payload loads without the style, as before', async ({
    page,
  }) => {
    await open(page, STORED_TINYMCE, 'bold,heading,lists,history')
    expect(await html(page)).toBe(STORED_WITHOUT_STYLE)
    await expect(page.locator('[data-command="textAlign"]')).toHaveCount(0)
  })

  test('the TinyMCE spelling with a space and a semicolon is written in the fixed form', async ({
    page,
  }) => {
    await open(page, '<p style="text-align: center; color: red;">a</p>')
    expect(await html(page)).toBe('<p style="text-align:center">a</p>')
    await expect(editorBox(page).locator('p')).toHaveCSS('text-align', 'center')
    await expect(editorBox(page).locator('p')).not.toHaveCSS('color', 'rgb(255, 0, 0)')
  })
})

test.describe('alignment buttons', () => {
  test('align the paragraph at the caret, show the pressed state and toggle off', async ({
    page,
  }) => {
    await open(page, '<p>one</p><p>two</p>')
    await editorBox(page).getByText('two').click()
    await tool(page, 'Align right').click()
    expect(await html(page)).toBe('<p>one</p><p style="text-align:right">two</p>')
    await expect(editorBox(page).getByText('two')).toHaveCSS('text-align', 'right')
    await expect(tool(page, 'Align right')).toHaveAttribute('aria-pressed', 'true')
    await expect(tool(page, 'Align left')).toHaveAttribute('aria-pressed', 'false')
    await expect(editorBox(page)).toBeFocused()

    await tool(page, 'Justify').click()
    expect(await html(page)).toBe('<p>one</p><p style="text-align:justify">two</p>')
    await tool(page, 'Justify').click()
    expect(await html(page)).toBe('<p>one</p><p>two</p>')

    await editorBox(page).getByText('one').click()
    await expect(tool(page, 'Align right')).toHaveAttribute('aria-pressed', 'false')
  })

  test('typing, Enter and undo keep the alignment in the fixed form', async ({ page }) => {
    await open(page, '<p>one</p>')
    await caretAtEnd(page, 'p')
    await tool(page, 'Align center').click()
    await page.keyboard.type(' more')
    await page.keyboard.press('Enter')
    await page.keyboard.type('next')
    const saved = await html(page)
    expect(saved).toBe(
      '<p style="text-align:center">one more</p><p style="text-align:center">next</p>',
    )
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(async () => html(page)).toBe('<p>one</p>')
  })

  test('Enter in an aligned list item makes an aligned item', async ({ page }) => {
    await open(page, '<ul><li style="text-align:right">one</li></ul>')
    await caretAtEnd(page, 'li')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    expect(await html(page)).toBe(
      '<ul><li style="text-align:right">one</li><li style="text-align:right">two</li></ul>',
    )
    await expect(tool(page, 'Align right')).toHaveAttribute('aria-pressed', 'true')
  })

  test('Enter in the middle of an aligned paragraph, heading or list item keeps the alignment on both parts', async ({
    page,
  }) => {
    for (const [selector, content, split] of [
      [
        'p',
        '<p style="text-align:center">onetwo</p>',
        '<p style="text-align:center">one</p><p style="text-align:center">two</p>',
      ],
      [
        'h2',
        '<h2 style="text-align:center">onetwo</h2>',
        '<h2 style="text-align:center">one</h2><h2 style="text-align:center">two</h2>',
      ],
      [
        'li',
        '<ul><li style="text-align:center">onetwo</li></ul>',
        '<ul><li style="text-align:center">one</li><li style="text-align:center">two</li></ul>',
      ],
    ] as const) {
      await open(page, content)
      await caretAt(page, selector, 3)
      await page.keyboard.press('Enter')
      expect(await html(page)).toBe(split)
    }
  })

  test('Enter at the end of an aligned heading starts a paragraph without alignment', async ({
    page,
  }) => {
    await open(page, '<h2 style="text-align:center">one</h2>')
    await caretAtEnd(page, 'h2')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    expect(await html(page)).toBe('<h2 style="text-align:center">one</h2><p>two</p>')
    await expect(tool(page, 'Align center')).toHaveAttribute('aria-pressed', 'false')
  })

  test('a heading and a list item made from an aligned paragraph keep the alignment', async ({
    page,
  }) => {
    await open(page, '<p style="text-align:center">one</p>')
    await editorBox(page).getByText('one').click()
    await tool(page, 'Heading 2').click()
    expect(await html(page)).toBe('<h2 style="text-align:center">one</h2>')
    await tool(page, 'Heading 2').click()
    await tool(page, 'Bulleted list').click()
    expect(await html(page)).toBe('<ul><li style="text-align:center">one</li></ul>')
    await expect(tool(page, 'Align center')).toHaveAttribute('aria-pressed', 'true')
  })

  test('have drawn icons and no axe violations in light and dark', async ({ page }) => {
    await open(page, '<p style="text-align:center">one</p>')
    for (const name of ['Align left', 'Align center', 'Align right', 'Justify']) {
      const drawn = await tool(page, name).evaluate((element) => {
        const style = getComputedStyle(element, '::before')
        return {
          content: style.content,
          image: style.backgroundImage,
          width: Number.parseFloat(style.width),
        }
      })
      expect(drawn.content).toBe('""')
      expect(drawn.image).toContain('linear-gradient')
      expect(drawn.width).toBeGreaterThan(8)
    }
    const violations = async (): Promise<string[]> =>
      (await new AxeBuilder({ page }).include('#app').analyze()).violations.map(
        ({ id, nodes }) => `${id}: ${String(nodes.length)}`,
      )
    expect(await violations()).toEqual([])
    await open(page, '<p style="text-align:center">one</p>', undefined, '&theme=vw-dark')
    expect(await violations()).toEqual([])
  })

  test('the drawn icons stay visible in forced colors mode', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' })
    await open(page, '<p style="text-align:center">one</p>')
    const forced = await tool(page, 'Align center').evaluate((element) => {
      const style = getComputedStyle(element, '::before')
      const probe = document.body.appendChild(document.createElement('span'))
      probe.style.color = 'ButtonText'
      const buttonText = getComputedStyle(probe).color
      probe.remove()
      return {
        active: matchMedia('(forced-colors: active)').matches,
        adjustable: CSS.supports('forced-color-adjust', 'none'),
        image: style.backgroundImage,
        adjust: style.forcedColorAdjust,
        color: style.color,
        buttonText,
      }
    })
    expect(forced.image).toContain('linear-gradient')
    if (forced.active) {
      expect(forced.color).toBe(forced.buttonText)
    }
    if (forced.active && forced.adjustable) {
      expect(forced.adjust).toBe('none')
    }
  })
})
