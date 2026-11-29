import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInThisContext } from 'node:vm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createEditor } from '../../core/editor.js'
import { bold } from '../../modules/bold.js'
import { paste } from '../../modules/paste.js'
import type * as TestingApi from '../../testing/index.js'

interface PackResult {
  readonly filename: string
  readonly files: readonly { readonly path: string }[]
}

const PACKAGE = '@einhasad-vue/vue-wysiwyg'

const helperTypes = {
  dispatchPaste: 'function',
  flushSelection: 'function',
  selectContents: 'function',
  setCaret: 'function',
  setSelection: 'function',
  typeText: 'function',
}

const describeExports =
  'JSON.stringify(Object.fromEntries(Object.entries(testing).map(([name, value]) => [name, typeof value])))'

const consumer = mkdtempSync(join(tmpdir(), 'vue-wysiwyg-commonjs-'))
const installed = join(consumer, 'node_modules', PACKAGE)
let packedFiles: string[] = []

const exportsSeenBy = (script: string): unknown =>
  JSON.parse(execFileSync(process.execPath, [script], { cwd: consumer, encoding: 'utf8' }))

beforeAll(() => {
  const env = { ...process.env }
  env['NODE_ENV'] = 'production'
  execSync('npm run build', { env, stdio: 'pipe' })
  const [packed] = JSON.parse(
    execSync(`npm pack --json --pack-destination "${consumer}"`, { env, encoding: 'utf8' }),
  ) as [PackResult]
  packedFiles = packed.files.map(({ path }) => path)
  mkdirSync(installed, { recursive: true })
  execSync(`tar -xzf "${join(consumer, packed.filename)}" -C "${installed}" --strip-components=1`)
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true }))
  writeFileSync(
    join(consumer, 'require.cjs'),
    `const testing = require('${PACKAGE}/testing')\nprocess.stdout.write(${describeExports})\n`,
  )
  writeFileSync(
    join(consumer, 'import.mjs'),
    `import * as testing from '${PACKAGE}/testing'\nprocess.stdout.write(${describeExports})\n`,
  )
}, 180_000)

afterAll(() => {
  rmSync(consumer, { recursive: true, force: true })
})

describe('the testing entry of the packed tarball', () => {
  it('returns the helpers to require() in a CommonJS project, as Jest and Playwright load it', () => {
    expect(exportsSeenBy('require.cjs')).toEqual(helperTypes)
  })

  it('returns the same helpers to import', () => {
    expect(exportsSeenBy('import.mjs')).toEqual(helperTypes)
  })

  it('ships CommonJS types that declare the same API as the ES module types', () => {
    expect(packedFiles).toEqual(
      expect.arrayContaining([
        'dist/testing/index.js',
        'dist/testing/index.d.ts',
        'dist/testing/index.cjs',
        'dist/testing/index.d.cts',
      ]),
    )
    const types = (file: string): string =>
      readFileSync(join(installed, 'dist/testing', file), 'utf8')
    expect(types('index.d.cts')).toBe(types('index.d.ts'))
  })

  it('runs dispatchPaste of the CommonJS build from its own source text, the way Playwright sends it to the page', () => {
    class BrowserDataTransfer {
      readonly #entries = new Map<string, string>()

      get types(): string[] {
        return [...this.#entries.keys()]
      }

      setData(type: string, value: string): void {
        this.#entries.set(type, value)
      }

      getData(type: string): string {
        return this.#entries.get(type) ?? ''
      }
    }
    class BrowserClipboardEvent extends Event {}
    const requireInConsumer = createRequire(join(consumer, 'require.cjs'))
    expect(requireInConsumer.resolve(`${PACKAGE}/testing`)).toMatch(/\/dist\/testing\/index\.cjs$/)
    const { dispatchPaste, setCaret } = requireInConsumer(`${PACKAGE}/testing`) as typeof TestingApi
    const inPage = runInThisContext(`(${dispatchPaste.toString()})`) as typeof dispatchPaste
    expect(inPage).not.toBe(dispatchPaste)
    const editor = createEditor({
      element: document.body.appendChild(document.createElement('div')),
      content: '<p>one</p>',
      modules: [bold(), paste()],
    })
    const pasted: ClipboardEvent[] = []
    document.addEventListener('paste', (event) => pasted.push(event), true)
    setCaret(editor.root.querySelector('p')?.firstChild as Text, 0)
    vi.stubGlobal('DataTransfer', BrowserDataTransfer)
    vi.stubGlobal('ClipboardEvent', BrowserClipboardEvent)
    expect(inPage(editor.root, '<b onclick="alert(1)">zero</b> ')).toBe(true)
    vi.unstubAllGlobals()
    expect(inPage(editor.root, { 'text/plain': 'two ' })).toBe(true)
    expect(pasted.map((event) => event.clipboardData instanceof BrowserDataTransfer)).toEqual([
      true,
      false,
    ])
    expect(pasted.map((event) => event instanceof BrowserClipboardEvent)).toEqual([true, false])
    expect(editor.getHTML()).toBe('<p><strong>zero</strong> two one</p>')
  })
})
