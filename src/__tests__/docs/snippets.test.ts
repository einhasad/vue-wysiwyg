// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { compileScript, parse } from 'vue/compiler-sfc'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

interface Snippet {
  readonly name: string
  readonly language: string
  readonly code: string
}

const ROOT = resolve(import.meta.dirname, '../../..')
const DOCUMENTS = ['README.md', 'docs/modules.md', 'docs/markdown.md']
const FENCE = /^```(ts|vue)\n([\s\S]*?)^```$/gm
const PACKAGE = '@einhasad-vue/vue-wysiwyg'

const UNTYPED_SLOT_PARAMETER_CODES = new Set([7006, 7031])

const SOURCE_PATHS = {
  [PACKAGE]: [resolve(ROOT, 'src/index.ts')],
  [`${PACKAGE}/theme.css`]: [resolve(ROOT, 'src/theme/theme.css')],
  [`${PACKAGE}/*`]: [resolve(ROOT, 'src/*/index.ts'), resolve(ROOT, 'src/*.ts')],
}

const VUE_TSC = resolve(ROOT, 'node_modules/vue-tsc/bin/vue-tsc.js')

const EVERY_SCOPED_SLOT = `<script setup lang="ts">
import { ref } from 'vue'
import { EditorToolbar } from '${PACKAGE}/theme'
import { WysiwygEditor } from '${PACKAGE}/vue'

const body = ref('')
</script>

<template>
  <WysiwygEditor v-model="body" label="Body">
    <template #toolbar="{ editor }">
      <EditorToolbar :editor="editor">
        <template #icon="item">{{ item.glyph.toLowerCase() }}</template>
      </EditorToolbar>
      <EditorToolbar :editor="editor">
        <template #button="{ item, label, pressed, disabled, run, attrs }">
          <button
            v-bind="attrs"
            type="button"
            :title="label.trim()"
            :aria-pressed="pressed"
            :aria-disabled="disabled"
            @click="run()"
          >
            {{ item.command }}
          </button>
        </template>
      </EditorToolbar>
      <output>{{ editor.getHTML().length }}</output>
    </template>
  </WysiwygEditor>
</template>
`

const THIRD_PARTY_TYPES = `
declare module 'linkedom' {
  export function parseHTML(html: string): { document: Document }
}
`

const snippetsOf = (document: string): Snippet[] =>
  [...readFileSync(resolve(ROOT, document), 'utf8').matchAll(FENCE)].map((match, index) => ({
    name: `${document}#${String(index + 1)}`,
    language: match[1] as string,
    code: match[2] as string,
  }))

const toTypeScript = ({ name, language, code }: Snippet): string => {
  if (language === 'ts') {
    return `${code}\nexport {}\n`
  }
  const { descriptor } = parse(code, { filename: `${name}.vue` })
  return compileScript(descriptor, { id: name, inlineTemplate: true }).content
}

const virtualPath = (index: number): string => resolve(ROOT, `__docs__/snippet-${String(index)}.ts`)

const typeErrors = (snippets: readonly Snippet[]): string[] => {
  const files = new Map(
    snippets.map((snippet, index) => [virtualPath(index), toTypeScript(snippet)]),
  )
  const typesFile = resolve(ROOT, '__docs__/third-party.d.ts')
  files.set(typesFile, THIRD_PARTY_TYPES)
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: ['vite/client'],
    strict: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: true,
    noEmit: true,
    paths: SOURCE_PATHS,
  }
  const host = ts.createCompilerHost(options)
  const readFile = host.readFile.bind(host)
  const getSourceFile = host.getSourceFile.bind(host)
  host.fileExists = (path) => files.has(path) || ts.sys.fileExists(path)
  host.readFile = (path) => files.get(path) ?? readFile(path)
  host.getSourceFile = (path, version, ...rest) => {
    const text = files.get(path)
    return text === undefined
      ? getSourceFile(path, version, ...rest)
      : ts.createSourceFile(path, text, version, true)
  }
  const program = ts.createProgram([...files.keys()], options, host)
  return snippets.flatMap((snippet, index) =>
    ts
      .getPreEmitDiagnostics(program, program.getSourceFile(virtualPath(index)))
      .filter(({ code }) => snippet.language === 'ts' || !UNTYPED_SLOT_PARAMETER_CODES.has(code))
      .map(
        (diagnostic) =>
          `${snippet.name}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`,
      ),
  )
}

const templateTypeErrors = (components: readonly Snippet[]): string[] => {
  const directory = mkdtempSync(join(tmpdir(), 'vue-wysiwyg-templates-'))
  try {
    const names = new Map(
      components.map((component, index) => {
        const file = `Component${String(index)}.vue`
        writeFileSync(join(directory, file), component.code)
        return [file, component.name]
      }),
    )
    writeFileSync(
      join(directory, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          types: ['vite/client'],
          typeRoots: [resolve(ROOT, 'node_modules')],
          strict: true,
          noUncheckedIndexedAccess: true,
          skipLibCheck: true,
          noEmit: true,
          paths: { ...SOURCE_PATHS, vue: [resolve(ROOT, 'node_modules/vue')] },
        },
        vueCompilerOptions: { strictTemplates: true },
        include: ['*.vue'],
      }),
    )
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [VUE_TSC, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
      { cwd: directory, encoding: 'utf8' },
    )
    const reported = stdout.split('\n').filter((line) => line.includes(': error TS'))
    const errors = reported
      .filter((line) => /^Component\d+\.vue\(/.test(line))
      .map((line) => line.replace(/^Component\d+\.vue/, (file) => names.get(file) ?? file))
    return status === 0 || reported.length
      ? errors
      : [`vue-tsc exited with ${String(status)}: ${stderr}`]
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('documentation snippets', () => {
  const snippets = DOCUMENTS.flatMap(snippetsOf)

  it('finds the README snippets', () => {
    expect(
      snippets.filter(({ name }) => name.startsWith('README.md')).length,
    ).toBeGreaterThanOrEqual(7)
  })

  it('typecheck against the sources', () => {
    expect(typeErrors(snippets)).toEqual([])
  }, 60_000)

  it('reports a type error in a snippet', () => {
    expect(
      typeErrors([
        {
          name: 'broken',
          language: 'ts',
          code: `import { createEditor } from '${PACKAGE}'\ncreateEditor({}).exec('nope')\n`,
        },
      ]),
    ).toEqual([expect.stringMatching(/^broken: Argument of type '"nope"' is not assignable/)])
  }, 60_000)
})

describe('component templates in the documentation', () => {
  const components = DOCUMENTS.flatMap(snippetsOf).filter(({ language }) => language === 'vue')

  it('typecheck with strict templates, slot props included', () => {
    expect(components.length).toBeGreaterThanOrEqual(4)
    expect(
      templateTypeErrors([
        ...components,
        { name: 'every scoped slot', language: 'vue', code: EVERY_SCOPED_SLOT },
      ]),
    ).toEqual([])
  }, 60_000)

  it('reports a type error in a template', () => {
    expect(
      templateTypeErrors([
        {
          name: 'broken',
          language: 'vue',
          code: EVERY_SCOPED_SLOT.replace('item.glyph.toLowerCase()', 'item.nope'),
        },
      ]),
    ).toEqual([
      expect.stringMatching(
        /^broken\(\d+,\d+\): error TS2339: Property 'nope' does not exist on type 'ToolbarItem'/,
      ),
    ])
  }, 60_000)
})
