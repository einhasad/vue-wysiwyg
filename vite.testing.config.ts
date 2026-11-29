import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

const fromRoot = (path: string): string => resolve(import.meta.dirname, path)

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: fromRoot('tsconfig.build.json'),
      entryRoot: 'src',
      include: ['src/testing/index.ts'],
      outDirs: { dir: fromRoot('dist'), moduleFormat: 'cjs' },
    }),
  ],
  build: {
    target: 'es2022',
    minify: false,
    sourcemap: false,
    emptyOutDir: false,
    lib: {
      entry: { 'testing/index': fromRoot('src/testing/index.ts') },
      formats: ['cjs'],
    },
  },
})
