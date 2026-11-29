import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Module } from '../../core/types.js'
import { heading, lists, bold } from '../../modules/index.js'
import { normalizeHTML } from '../../normalize/index.js'
import { createSchema, sanitize } from '../../sanitize/index.js'

const ALIGNMENTS = ['left', 'center', 'right', 'justify']

const align: Module = { name: 'align', schema: { lineStyles: { 'text-align': ALIGNMENTS } } }

const content = [heading(), lists(), bold()]
const plain = createSchema(content)
const aligned = createSchema([...content, align])

const STORED_TINYMCE =
  '<h2 style="text-align:left">Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'
const STORED_WITHOUT_STYLE =
  '<h2>Package</h2><p>Lift&nbsp;kit</p><ul><li><strong>Wheels</strong></li></ul>'

const ALLOWED_STYLE = /^text-align:(left|center|right|justify)$/

const styleAttributes = (html: string): string[] => {
  const template = document.createElement('template')
  template.innerHTML = html
  return [...template.content.querySelectorAll('[style]')].map(
    (element) => element.getAttribute('style') as string,
  )
}

describe('schema without lineStyles', () => {
  it('has the same tag rules as before and allows no style', () => {
    expect(plain.tags.get('p')).toEqual({ kind: 'block', attrs: [], urlAttrs: undefined })
    expect(plain.lineStyles).toBeUndefined()
  })

  it('drops the style of the stored TinyMCE payload, as 0.2.0 did', () => {
    expect(sanitize(STORED_TINYMCE, { schema: plain })).toBe(STORED_WITHOUT_STYLE)
    expect(normalizeHTML(STORED_TINYMCE, plain)).toBe(STORED_WITHOUT_STYLE)
  })

  it('loads content saved without styles byte-identical with and without lineStyles', () => {
    expect(sanitize(STORED_WITHOUT_STYLE, { schema: plain })).toBe(STORED_WITHOUT_STYLE)
    expect(sanitize(STORED_WITHOUT_STYLE, { schema: aligned })).toBe(STORED_WITHOUT_STYLE)
    expect(normalizeHTML(STORED_WITHOUT_STYLE, aligned)).toBe(STORED_WITHOUT_STYLE)
  })
})

describe('schema with lineStyles', () => {
  it('holds the allowed styles on the schema and leaves the tag rules as they were', () => {
    expect(aligned.lineStyles).toEqual({ 'text-align': ALIGNMENTS })
    expect([...aligned.tags]).toEqual([...plain.tags])
  })

  it('keeps an allowed style on blocks and list items only', () => {
    expect(
      sanitize(
        '<h2 style="text-align:center">a</h2><ul style="text-align:center"><li style="text-align:center"><strong style="text-align:center">b</strong><br style="text-align:center">c</li></ul>',
        { schema: aligned },
      ),
    ).toBe(
      '<h2 style="text-align:center">a</h2><ul><li style="text-align:center"><strong>b</strong><br>c</li></ul>',
    )
  })

  it('merges the values of several modules for one property', () => {
    const schema = createSchema([
      { name: 'a', schema: { lineStyles: { 'text-align': ['left'] } } },
      { name: 'b', schema: { lineStyles: { 'text-align': ['right'], direction: ['rtl'] } } },
    ])
    expect(schema.lineStyles).toEqual({
      'text-align': ['left', 'right'],
      direction: ['rtl'],
    })
    expect(sanitize('<p style="direction: rtl; text-align: right">a</p>', { schema })).toBe(
      '<p style="text-align:right;direction:rtl">a</p>',
    )
  })

  it('keeps the stored TinyMCE payload byte-identical', () => {
    expect(sanitize(STORED_TINYMCE, { schema: aligned })).toBe(STORED_TINYMCE)
    expect(normalizeHTML(STORED_TINYMCE, aligned)).toBe(STORED_TINYMCE)
    expect(sanitize(sanitize(STORED_TINYMCE, { schema: aligned }), { schema: aligned })).toBe(
      STORED_TINYMCE,
    )
  })

  it.each(ALIGNMENTS)('keeps text-align:%s on a paragraph, a heading and a list item', (value) => {
    const html = `<p style="text-align:${value}">a</p><h3 style="text-align:${value}">b</h3><ol><li style="text-align:${value}">c</li></ol>`
    expect(sanitize(html, { schema: aligned })).toBe(html)
  })

  it.each([
    ['text-align: left;', 'text-align:left'],
    ['text-align : center ;', 'text-align:center'],
    ['  TEXT-ALIGN:Right', 'text-align:right'],
    ['text-align:\tjustify\n;', 'text-align:justify'],
    ['color: red; text-align: center; font-size: 40px', 'text-align:center'],
    ['text-align:left;text-align:right', 'text-align:right'],
    ['text-align:center;text-align:bogus', 'text-align:center'],
    [';;text-align:left;;', 'text-align:left'],
  ])('writes %j as the one fixed form %j', (style, canonical) => {
    expect(sanitize(`<p style="${style}">a</p>`, { schema: aligned })).toBe(
      `<p style="${canonical}">a</p>`,
    )
  })

  it.each([
    'text-align:start',
    'text-align:end',
    'text-align:inherit',
    'text-align:center !important',
    'text-align:left right',
    'text-align:',
    'text-align',
    'text-align:left:right',
    'text-align:"left"',
    'text-align:url(left)',
    'text-align:\\6c eft',
    'text-alignment:left',
    'x-text-align:left',
    'color:red',
    '',
  ])('drops the style %j', (style) => {
    expect(sanitize(`<p style='${style}'>a</p>`, { schema: aligned })).toBe('<p>a</p>')
  })

  it('never keeps a style on inline tags, br, lists or unknown wrappers', () => {
    expect(
      sanitize(
        '<ul style="text-align:center"><li>a <strong style="text-align:center">b</strong><br style="text-align:center"></li></ul><span style="text-align:center">c</span>',
        { schema: aligned },
      ),
    ).toBe('<ul><li>a <strong>b</strong><br></li></ul>c')
  })

  it('keeps the alignment of a div renamed to p and of a block container renamed to p', () => {
    expect(
      sanitize(
        '<div style="text-align: right;">a</div><blockquote style="text-align:center">b</blockquote>',
        { schema: aligned },
      ),
    ).toBe('<p style="text-align:right">a</p><p style="text-align:center">b</p>')
  })

  it('ignores the legacy align attribute', () => {
    expect(sanitize('<p align="center">a</p>', { schema: aligned })).toBe('<p>a</p>')
  })
})

describe('lineStyles safety', () => {
  it.each([
    ['an upper-case property', { 'Text-Align': ['left'] }],
    ['a property with a colon', { 'text-align:left;color': ['red'] }],
    ['an event-like property', { onclick: ['x'] }],
    ['the constructor property', { constructor: ['x'] }],
    ['a value with a function', { 'text-align': ['url(x)'] }],
    ['a value with a space', { 'text-align': ['left right'] }],
    ['a value with a semicolon', { 'text-align': ['left;color:red'] }],
    ['a value with a quote', { 'text-align': ['"left"'] }],
    ['a numeric value', { width: ['100px'] }],
    ['an empty value', { 'text-align': [''] }],
  ])('rejects %s', (_name, lineStyles) => {
    expect(() => createSchema([{ name: 'bad', schema: { lineStyles } }])).toThrow(TypeError)
  })

  it('still rejects style as an allowed attribute', () => {
    expect(() =>
      createSchema([{ name: 'bad', schema: { tags: { p: { kind: 'block', attrs: ['style'] } } } }]),
    ).toThrow(TypeError)
  })

  it.each([
    'text-align:center;background:url(javascript:alert(1))',
    'background:url(javascript:alert(1));text-align:center',
    'text-align:center;width:expression(alert(1))',
    'text-align:center;position:fixed;top:0;left:0;width:100%;height:100%',
    'text-align:center;behavior:url(x.htc)',
    'text-align:center;-moz-binding:url(x)',
    'text-align:center/**/;color:red',
    'text-align:center;}body{display:none',
    'text-align:center&#59;color:red',
    'text-align:center\;color:red',
    'TEXT-ALIGN:CENTER;COLOR:RED',
    '__proto__:left;text-align:center',
    'constructor:left;text-align:center',
    'text-align:center;toString:left',
  ])('keeps nothing but the fixed declaration of %j', (style) => {
    const output = sanitize(`<p style="${style}" onclick="alert(1)">a</p>`, { schema: aligned })
    expect(output).not.toMatch(/url|expression|position|behavior|binding|color|onclick|display/i)
    for (const value of styleAttributes(output)) {
      expect(value).toMatch(ALLOWED_STYLE)
    }
  })

  it('cannot be broken out of with quotes in the attribute', () => {
    const output = sanitize(
      '<p style="text-align:left&quot; onmouseover=&quot;alert(1)">a</p><p style=\'text-align:left" onmouseover="alert(1)\'>b</p>',
      { schema: aligned },
    )
    expect(output).toBe('<p>a</p><p>b</p>')
  })

  it('fuzz: every style attribute in the output is one fixed declaration', () => {
    const piece = fc.constantFrom(
      'text-align',
      'TEXT-ALIGN',
      'left',
      'center',
      'right',
      'justify',
      'start',
      ':',
      ';',
      ' ',
      '!important',
      'url(javascript:alert(1))',
      'color:red',
      '"',
      "'",
      '\\',
      '/*',
      '*/',
      '}',
      '<',
      '>',
      '&#59;',
      '\n',
    )
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 12 }), (pieces) => {
        const element = document.createElement('p')
        element.setAttribute('style', pieces.join(''))
        element.textContent = 'a'
        const output = sanitize(element.outerHTML, { schema: aligned })
        expect(output).toMatch(/^<p( style="text-align:(left|center|right|justify)")?>a<\/p>$/)
        expect(sanitize(output, { schema: aligned })).toBe(output)
      }),
      { numRuns: 500 },
    )
  })

  it('stays linear on a huge style attribute', () => {
    const timeOf = (size: number): number => {
      const style = `${';'.repeat(size)}${' '.repeat(size)}text-align${' '.repeat(size)}:${' '.repeat(size)}x${':'.repeat(size)}`
      const started = performance.now()
      expect(sanitize(`<p style="${style}">a</p>`, { schema: aligned })).toBe('<p>a</p>')
      return performance.now() - started
    }
    timeOf(1000)
    expect(timeOf(100_000)).toBeLessThan(2000)
  })
})
