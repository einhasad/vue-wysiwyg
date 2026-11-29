# @einhasad-vue/vue-wysiwyg

Tiny, modular, XSS-safe WYSIWYG editor for Vue 3 with a headless core and Markdown and HTML input and output.

**[Live demo](https://einhasad.github.io/vue-wysiwyg/)** ·
[CDN smoke test](https://einhasad.github.io/vue-wysiwyg/npm.html) · [Modules](./docs/modules.md) ·
[Markdown](./docs/markdown.md) · [Security](./SECURITY.md) · [Changelog](./CHANGELOG.md)

> Status: pre-1.0. The API can change between minor versions; breaking changes are listed in the changelog.

## Why

- **Small**: the headless core is about 5 kB gzipped (5.3 kB), a typical editor (core + `starterKit`) is 9.6 kB,
  and modules you do not import cost 0 bytes. Every size is gated in CI.
- **Safe**: all HTML that reaches the live editor DOM (initial content, `setHTML`, paste, drop, undo) goes through an
  allow-list sanitizer that rebuilds fresh nodes. Every link passes one URL policy.
- **Native typing**: the DOM is the model. Typing, IME, spellcheck and autocorrect stay with the browser; the editor
  only normalizes the result against a schema. No `document.execCommand`.
- **Modular**: bold, italic, underline, headings, lists, links, history, paste cleanup, placeholder, character count,
  clear formatting, Markdown, the Vue binding and the theme are separate imports.
- **Markdown and HTML**: `v-model` holds HTML or Markdown (CommonMark subset), and `''` when the editor is empty.
- **MIT**: no API key, no telemetry, no cloud, zero runtime dependencies.

## Why not

- You need tables, images, collaboration, mentions, comments or track changes. These are non-goals for v1.
- You need a JSON document model or complete GFM Markdown. Look at Tiptap, Lexical or Milkdown.
- You need Vue 2 or old browsers (see [Browser support](#browser-support)).
- You edit very long documents. Every keystroke normalizes the whole document: about 4-10 ms per keystroke at 3000
  paragraphs on a desktop CPU, and several times more on a mid-range phone. Documents of a few hundred paragraphs
  stay well under a frame.

## Install

```sh
npm install @einhasad-vue/vue-wysiwyg
```

`vue` ^3.5 is a peer dependency, needed only by the `./vue` and `./theme` subpaths.

The package is ESM only (Node 20 or newer), except the [test helpers](#testing), which also ship as CommonJS. The
[live demo](https://einhasad.github.io/vue-wysiwyg/)
runs the current source; the [CDN smoke test](https://einhasad.github.io/vue-wysiwyg/npm.html) loads the published
package from jsDelivr without a build step (`?v=<version>` picks a version, `latest` by default).

## Quick start: Vue component

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { EditorToolbar } from '@einhasad-vue/vue-wysiwyg/theme'
import { WysiwygEditor } from '@einhasad-vue/vue-wysiwyg/vue'
import '@einhasad-vue/vue-wysiwyg/theme.css'

const body = ref('<p>Hello <strong>world</strong></p>')
const modules = starterKit({
  heading: { levels: [2, 3] },
  placeholder: { text: 'Write something' },
})
</script>

<template>
  <WysiwygEditor v-model="body" class="vw-editor" :modules="modules" label="Article" name="body">
    <template #toolbar="{ editor }">
      <EditorToolbar :editor="editor" />
    </template>
  </WysiwygEditor>
</template>
```

`WysiwygEditor` props: `v-model` (string, `''` when empty; `null` is accepted and read as `''`, the emitted value is
always a string), `modules`, `format` and `sanitizer` (read once on mount),
`readonly`, `label` (the accessible name; an empty string falls back to "Rich text editor"), `labelledby` (the id of
the element that names the editor; wins over `label`) and `name` (renders a hidden input for native form posts). It
emits `focus` and `blur` and exposes `editor`.
An echoed `v-model` value does not reset the content, so the caret never jumps.

`v-model` is updated only after a user edit. Until then it keeps the string you passed in, while the editor and the
hidden input hold the sanitized, normalized HTML (for example every link gets its fixed
`rel="noopener noreferrer nofollow"`, and an `onclick` is gone). Save `editor.getValue()` or the hidden input value if
you need the normalized form, and always sanitize stored HTML where you render it (see
[Security](#security-sanitize-where-html-is-rendered)).

## Quick start: headless

Your own toolbar in Vue, with `useEditor`, `useEditorState` and `EditorContent`:

```vue
<script setup lang="ts">
import { bold, history, italic } from '@einhasad-vue/vue-wysiwyg/modules'
import { EditorContent, useEditor, useEditorState } from '@einhasad-vue/vue-wysiwyg/vue'

const editor = useEditor({
  content: '<p>Notes</p>',
  modules: [bold(), italic(), history()],
  label: 'Notes',
})
const isBold = useEditorState(editor, (current) => current.isActive('bold'))
</script>

<template>
  <button type="button" :aria-pressed="isBold" @mousedown.prevent @click="editor?.exec('bold')">
    Bold
  </button>
  <EditorContent :editor="editor" />
</template>
```

Without Vue, on any element:

```ts
import { createEditor } from '@einhasad-vue/vue-wysiwyg'
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'

const editor = createEditor({
  element: document.querySelector<HTMLElement>('#editor') ?? undefined,
  content: '<p>Hello</p>',
  modules: starterKit(),
  label: 'Description',
})

editor.on('update', () => {
  console.log(editor.getHTML())
})
editor.exec('heading', 2)
editor.exec('bold')
editor.destroy()
```

Editor API: `getHTML`/`setHTML(html, { history })`, `getValue`/`setValue(value, { history })` (in the editor `format`:
`htmlFormat` from the package root by default, or `markdownFormat`; without `history: true` an outside change clears
undo/redo), `isEmpty`, `textLength` (UTF-16 code units, like `String.length`), `exec(name, arg)`, `can(name)`,
`isActive(name, arg)`, `transact(fn)`, `selection.save`/`restore`, `setReadonly`, `focus`, `on(event, listener)` (`update`, `selection`, `focus`, `blur`, `keydown`, `beforeChange`, `readonly`,
`destroy`) and `destroy`. Command names and arguments are typed: `exec('heading', 2)` compiles, `exec('nope')` does not.
A name held in a variable typed `CommandName` (or any union of names) takes an optional argument typed `CommandArg`,
so a toolbar of your own needs no cast:

```ts
import type { CommandArg, CommandName, Editor } from '@einhasad-vue/vue-wysiwyg'
import '@einhasad-vue/vue-wysiwyg/modules'

interface ToolbarAction {
  readonly command: CommandName
  readonly arg?: CommandArg
}

export const runAction = (editor: Editor, { command, arg }: ToolbarAction): boolean =>
  editor.exec(command, arg)
```

## Modules

Import from the `@einhasad-vue/vue-wysiwyg/modules` barrel or one file at a time from
`@einhasad-vue/vue-wysiwyg/modules/<name>`; the barrel is tree-shakeable, so both cost the same.
`starterKit(options)` returns the first nine modules below. Pass `false` to leave one out, or the module options:
`starterKit({ underline: false, link: { target: '_blank' } })`.

| Module                           | Commands and keys                                                                        | Core + module, gzip     |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------- |
| `bold()`                         | `bold`, `Mod-b`                                                                          | 6.3 kB                  |
| `italic()`                       | `italic`, `Mod-i`                                                                        | +0.03 kB next to `bold` |
| `underline()`                    | `underline`, `Mod-u`                                                                     | 6.3 kB                  |
| `heading({ levels })`            | `heading` (level 1-6), `Mod-Alt-1` to `Mod-Alt-6`                                        | 5.9 kB                  |
| `lists({ types })`               | `bulletList`, `orderedList`, `indentList`, `outdentList`, `Tab`, `Shift-Tab`             | 6.5 kB                  |
| `link({ target, onShortcut })`   | `link` (a URL, or `null` to remove), `Mod-k`                                             | 6.3 kB                  |
| `history({ depth, groupDelay })` | `undo`, `redo`, `Mod-z`, `Mod-Shift-z`, `Mod-y`                                          | 5.8 kB                  |
| `paste()`                        | Word and Google Docs cleanup, `Mod-Shift-v` plain paste, URL to link                     | 6.3 kB                  |
| `placeholder({ text })`          | `data-placeholder`, `aria-placeholder`, `is-empty` class                                 | 5.5 kB                  |
| `characterCount({ limit })`      | `count()`, `words()`; blocks typing and truncates paste over `limit`                     | 5.9 kB                  |
| `markdownShortcuts()`            | `# `, `- `, `1. `, `**bold**`, `*italic*` while typing                                   | 6.0 kB                  |
| `clearFormat({ keep })`          | `clearFormat`: removes bold, italic, underline and other marks from the selection        | 5.9 kB                  |
| `textAlign()`                    | `textAlign` (`'left'`, `'center'`, `'right'` or `'justify'`): aligns the selected blocks | 5.8 kB                  |

| Entry                                | gzip    |
| ------------------------------------ | ------- |
| core `createEditor`                  | 5.3 kB  |
| core + `starterKit()`                | 9.6 kB  |
| core + `./vue`                       | 6.1 kB  |
| core + `./vue` + `./theme`           | 8.1 kB  |
| `theme.css`                          | 1.2 kB  |
| `./sanitize` `sanitize`              | 2.0 kB  |
| `./markdown` `mdToHtml` + `htmlToMd` | 2.4 kB  |
| everything                           | 16.0 kB |

Sizes are measured with size-limit (esbuild, minified, gzip, `vue` excluded). Options, commands, keys and behavior of
every module are in [docs/modules.md](./docs/modules.md), including how to write your own with `defineModule`.

## Markdown

```ts
import { createEditor } from '@einhasad-vue/vue-wysiwyg'
import { htmlToMd, markdownFormat, mdToHtml } from '@einhasad-vue/vue-wysiwyg/markdown'
import { markdownShortcuts, starterKit } from '@einhasad-vue/vue-wysiwyg/modules'

const editor = createEditor({
  format: markdownFormat,
  content: '# Title\n\nSome **bold** text',
  modules: [...starterKit(), markdownShortcuts()],
})

editor.getValue() // '# Title\n\nSome **bold** text'
editor.getHTML() // '<h1>Title</h1><p>Some <strong>bold</strong> text</p>'
htmlToMd(mdToHtml('- one\n- two')) // '- one\n- two'
```

With `<WysiwygEditor :format="markdownFormat">` the `v-model` holds Markdown. The dialect is a CommonMark subset
(paragraphs, line breaks, ATX headings, strong, em, links, nested lists, escapes), and everything else stays text. Raw
HTML in Markdown is never passed through, and parsing is linear in the input length. Lossy cases are listed in
[docs/markdown.md](./docs/markdown.md).

## Security: sanitize where HTML is rendered

The rule is **protect at render**: HTML is sanitized exactly where it is inserted into a live DOM.

- The editor sanitizes everything it renders into its own `contenteditable`: initial content, `setHTML`/`setValue`
  (Markdown too), paste, drop and history restore. Links go through `safeUrl`, which allows only `http`, `https`,
  `mailto`, `tel` and relative URLs by default.
- **`getHTML` is not re-sanitized.** It serializes the editor DOM, which is already clean. Stored HTML is untrusted
  when you display it later: it may have been changed in the database, by an API client or by another app.
- **Sanitize at render: call `sanitize(html, { schema })` before `v-html`/`innerHTML`.**

```ts
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { createSchema, sanitize } from '@einhasad-vue/vue-wysiwyg/sanitize'

const schema = createSchema(starterKit())

export function renderArticle(element: HTMLElement, storedHtml: string): void {
  element.innerHTML = sanitize(storedHtml, { schema })
}

sanitize('<p onclick="x()">safe</p><script>alert(1)</script>', { schema }) // '<p>safe</p>'
```

```vue
<script setup lang="ts">
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { createSchema, sanitize } from '@einhasad-vue/vue-wysiwyg/sanitize'

const props = defineProps<{ body: string }>()
const schema = createSchema(starterKit())
</script>

<template>
  <article v-html="sanitize(props.body, { schema })" />
</template>
```

Pass the schema of the editor that wrote the HTML (`createSchema(modules)` or `editor.schema`), so the allowed
formatting survives and nothing else does. To add DOMPurify, pass the editor option
`sanitizer: (html) => DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true })`; the built-in allow-list still runs
after it. The threat model, the sanitizer guarantees and how to report a vulnerability are in
[SECURITY.md](./SECURITY.md).

## Rendering stored HTML

The output of `getHTML` is meant to be rendered the way the editor shows it. These rules keep the page and the editor
the same:

- **Sanitize before `v-html`/`innerHTML`** with the schema of the editor that wrote the HTML (see the section above).
  Elements outside the schema are unwrapped and their text kept; `div` and block containers the schema does not allow
  (`section`, `article`, `blockquote`, `pre`, `figure`, `dt`/`dd`, table cells, headings and list items without their
  module, and similar) become `p`, `b` becomes `strong` and `i` becomes `em`; a wrapper around paragraphs is removed so
  the paragraphs stay separate. `script`, `style`, `iframe`, form controls (`button`, `input`, `textarea`, `select`),
  SVG, MathML and the other elements listed in [SECURITY.md](./SECURITY.md#sanitizer-guarantees) are removed with
  their content.
- **Whitespace**: the editor root uses `white-space: pre-wrap`, so spaces the user typed are kept, including double
  spaces and spaces at the end of a line. Render the output with the same rule, or double spaces collapse on the page.
  Pretty-printed source HTML is not affected: when HTML enters the editor (initial content, `setHTML`, paste), a
  whitespace run that contains a line break becomes one space, and it is removed at the start and end of a block.
- **Links**: `rel="noopener noreferrer nofollow"` is a fixed attribute of every link and cannot be removed by
  content. `link({ target: '_blank' })` (or `starterKit({ link: { target: '_blank' } })`) adds a fixed `target` to
  every link; without it a `target` in stored HTML is dropped. A link whose URL `safeUrl` rejects keeps its text and
  its fixed attributes but loses `href` (`<a rel="…">text</a>`); it is not a link, and `theme.css` shows it as plain
  text.
- **Alignment**: with the `textAlign` module a paragraph, heading or list item can carry
  `style="text-align:left"`, `center`, `right` or `justify`, always in exactly this form. It is the only `style` the
  sanitizer keeps, and only with a schema that contains the module (`createSchema([...modules, textAlign()])` or
  `editor.schema`); without it every `style` attribute is dropped. A Content Security Policy that forbids inline style
  attributes (`style-src` without `'unsafe-inline'`) also blocks this alignment where you render the HTML.
  Enter inside an aligned paragraph, heading or list item keeps the alignment on both parts, and Enter at the end of
  an aligned paragraph or list item gives it to the new one. Enter at the end of an aligned heading starts a paragraph
  without alignment, so the text under a centered heading is centered only when the user aligns it.
- **Empty lines** can keep the mark the caret had (`<p><strong><br></strong></p>`): the editor uses it to keep bold on
  after Enter. It renders as an empty line.

```ts
import { createEditor } from '@einhasad-vue/vue-wysiwyg'
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { sanitize } from '@einhasad-vue/vue-wysiwyg/sanitize'

const editor = createEditor({ modules: starterKit({ link: { target: '_blank' } }) })

export function renderStored(element: HTMLElement, storedHtml: string): void {
  element.style.whiteSpace = 'pre-wrap'
  element.innerHTML = sanitize(storedHtml, { schema: editor.schema })
}

sanitize('<div><p>a</p><p>b</p></div>', { schema: editor.schema }) // '<p>a</p><p>b</p>'
sanitize('<section>Steel</section><blockquote>bumper</blockquote>', { schema: editor.schema }) // '<p>Steel</p><p>bumper</p>'
```

Lower-level exports for the same pipeline:

- `sanitizeToFragment(html, { schema })` from `./sanitize` is `sanitize` returning a `DocumentFragment` instead of a
  string.
- `@einhasad-vue/vue-wysiwyg/normalize` exports `normalizeHTML(html, schema)`, which sanitizes and normalizes HTML the
  way the editor stores it (`''` when empty), and `isEmptyHTML(html)`, which tells whether HTML has no visible content.
  `normalizeElement(root, schema)` normalizes a live element in place and returns whether it changed anything, and
  `isEmptyNode(node)` is `isEmptyHTML` for an element or a fragment.

```ts
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { isEmptyHTML, normalizeHTML } from '@einhasad-vue/vue-wysiwyg/normalize'
import { createSchema } from '@einhasad-vue/vue-wysiwyg/sanitize'

const schema = createSchema(starterKit())

normalizeHTML('<div>a<b>b</b></div>', schema) // '<p>a<strong>b</strong></p>'
isEmptyHTML('<p><br></p>') // true
```

## SSR and Nuxt

- Every subpath evaluates without a DOM. `./vue` and `./theme` touch the DOM only after mount.
- On the server `WysiwygEditor` and `EditorContent` render an empty host, never the model HTML. The editor is created
  in `onMounted` on the client, so no `<ClientOnly>` wrapper is needed.
- To sanitize on the server, pass any `Document` implementation, such as linkedom or jsdom:

```ts
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import { createSchema, sanitize } from '@einhasad-vue/vue-wysiwyg/sanitize'
import { parseHTML } from 'linkedom'

const { document } = parseHTML('<!doctype html><html><body></body></html>')
const schema = createSchema(starterKit())

export const sanitizeOnServer = (html: string): string => sanitize(html, { schema, document })
```

In Nuxt, add `css: ['@einhasad-vue/vue-wysiwyg/theme.css']` to `nuxt.config.ts` and use the components as in the
quick start.

## Theming

`theme.css` is optional. It styles the editor, the toolbar and the link popover inside an element with the
`vw-editor` class. All selectors use `:where()` (zero specificity), so any rule of yours wins. Override the variables:

```css
.vw-editor {
  --vw-accent: #7c3aed;
  --vw-radius: 0;
  --vw-min-height: 12rem;
}
```

Variables: `--vw-bg`, `--vw-fg`, `--vw-muted`, `--vw-border`, `--vw-input-border` (the link URL field),
`--vw-accent`, `--vw-pressed-bg`, `--vw-hover-bg`, `--vw-readonly-bg`, `--vw-error`, `--vw-focus-ring`, `--vw-radius`,
`--vw-gap`, `--vw-padding`, `--vw-min-height`, `--vw-font`.

Only `a[href]` is styled as a link; an `<a>` left without `href` (rejected URL) looks like plain text. In an empty
heading the placeholder is drawn at the heading's font size. Long words wrap (`overflow-wrap: anywhere`), so they never
widen the editor.

Dark mode follows `prefers-color-scheme`. `.vw-dark` on the editor, or `.dark` or `[data-theme='dark']` on an
ancestor, forces it; `.vw-light` opts out of the system dark mode.

### Toolbar

`EditorToolbar` from `./theme` renders one button per item, only for commands the editor has. Props:

| Prop       | Type                      | Default               | Purpose                                                   |
| ---------- | ------------------------- | --------------------- | --------------------------------------------------------- |
| `editor`   | `Editor \| null`          | `null`                | the editor the buttons act on; nothing renders without it |
| `messages` | `Partial<EditorMessages>` | `defaultMessages`     | labels (i18n), merged over the defaults                   |
| `items`    | `readonly ToolbarItem[]`  | `defaultToolbarItems` | the buttons and their order                               |

A `ToolbarItem` is `{ command, glyph, level?, arg?, label? }`:

- `command` is the command the button runs; an item whose command the editor does not have is not rendered.
- `glyph` is the text shown when the `#icon` slot renders nothing.
- `level` is a heading level; the button is hidden when the `heading` module does not allow that level.
- `arg` is the argument passed to `exec` and `isActive`; it wins over `level`.
- `label` is the accessible name and tooltip. Without it the name comes from `messages`: for an item with a text
  argument the key is the command followed by the capitalised argument when that message exists (`textAlign` with
  `arg: 'center'` reads `textAlignCenter`), otherwise `messages[command]` (`{level}` is replaced by the argument). A
  command without a message is named by the command name.

`defaultToolbarItems` holds, in this order: `bold`, `italic`, `underline`, `clearFormat`, `heading` levels 1 to 6,
`bulletList`, `orderedList`, `outdentList`, `indentList`, `textAlign` with `arg` `left`, `center`, `right` and
`justify`, `link`, `undo` and `redo`. The indent buttons come with the `lists` module, "Clear formatting" with the
`clearFormat` module and the four alignment buttons with the `textAlign` module. Indent and clear formatting have no
pressed state and are disabled when they cannot run (the list item at the caret cannot move, or nothing is selected).

Icons are replaced through the `#icon` slot, which receives the item.

Every button carries `data-command` (the command), `data-level` (the `level` of a heading item) and `data-arg` (the
`arg` of an item that has one). They are stable hooks for tests and CSS, independent of the label language:
`[data-command='bold']`, `[data-command='heading'][data-level='2']`.

```ts
import { defaultToolbarItems, type ToolbarItem } from '@einhasad-vue/vue-wysiwyg/theme'

export const items: readonly ToolbarItem[] = [
  ...defaultToolbarItems.filter(({ command }) => command !== 'heading' && command !== 'link'),
  { command: 'heading', glyph: 'T', arg: 2, label: 'Title' },
]
```

Pass them with `<EditorToolbar :editor="editor" :items="items" />`.

#### Your own button element: the `#button` slot

By default every item is a `<button class="vw-button">`. With the `#button` scoped slot you render the button of your
design system instead, and the toolbar keeps doing the rest: item state, one tab stop with ArrowLeft, ArrowRight, Home
and End, Alt+F10 from the editor, Escape back to it, `aria-controls`, the link popover and restoring the editor
selection before a command runs.

```vue
<script setup lang="ts">
import type { Editor } from '@einhasad-vue/vue-wysiwyg'
import { EditorToolbar } from '@einhasad-vue/vue-wysiwyg/theme'

defineProps<{ editor: Editor | null }>()
</script>

<template>
  <EditorToolbar :editor="editor">
    <template #button="{ item, pressed, disabled, run, attrs }">
      <button
        v-bind="attrs"
        type="button"
        :class="['my-button', { 'my-button--on': pressed, 'my-button--off': disabled }]"
        @click="run"
      >
        {{ item.glyph }}
      </button>
    </template>
  </EditorToolbar>
</template>
```

Slot props (type `ToolbarButtonSlotProps` from `./theme`):

| Prop       | Type                   | Meaning                                                                           |
| ---------- | ---------------------- | --------------------------------------------------------------------------------- |
| `item`     | `ToolbarItem`          | the item of this button                                                           |
| `label`    | `string`               | its accessible name (from `item.label` or `messages`)                             |
| `pressed`  | `boolean \| undefined` | whether the selection has the format; `undefined` for a button without that state |
| `disabled` | `boolean`              | `!editor.can(command)`                                                            |
| `run`      | `() => void`           | runs the command (or opens the link popover); does nothing while disabled         |
| `attrs`    | `Record<string, …>`    | bind it on the focusable element with `v-bind`                                    |

`attrs` holds `tabindex`, `title`, `aria-label`, `aria-pressed`, `aria-disabled`, `data-command`, `data-level`,
`data-arg` and the `mousedown` and `focus` listeners that keep the editor selection and move the tab stop. It has no
click listener: call `run` from your own click event, so a command never runs twice.

- Bind `attrs` on the element that takes focus (the `<button>`, or a component whose root is the button). The toolbar
  finds its buttons by `data-command`, so a wrapper around the button is fine.
- Keep a disabled button focusable, as the default buttons are (`aria-disabled` is in `attrs`), so keyboard users can
  still reach and read it. If your component sets the native `disabled` attribute instead, the arrow keys skip that
  button and the tab stop moves to the first button that is not disabled.
- The `#icon` slot is not rendered when `#button` is given; draw the icon inside your button.

`LinkPopover` from `./theme` is the link form `EditorToolbar` opens, for use in a toolbar of your own: props `editor`
and `messages` (the link labels `link`, `linkUrl`, `linkApply`, `linkRemove`, `linkCancel` and `linkInvalid` of
`EditorMessages`, so `defaultMessages` or your own complete messages fit), and a `close` event after apply, remove or
cancel. Render it while the selection to link is in the editor; it saves that selection when it is created.

## Accessibility

- The editor root is `role="textbox"` with `aria-multiline`, `aria-label` (from `label`; "Rich text editor" when no
  label is given and the element has no `aria-label`), `aria-readonly` and `aria-placeholder`. A readonly editor
  keeps `tabindex="0"`, so it can still be reached with Tab to read and copy.
- `EditorToolbar` follows the WAI-ARIA toolbar pattern: one tab stop, roving `tabindex`, ArrowLeft, ArrowRight, Home
  and End, `aria-pressed` and `aria-disabled` from the editor state, and `aria-controls` pointing to the editor.
  Alt+F10 in the editor moves focus to the toolbar and Escape returns it; there is no keyboard trap. Buttons rendered
  through the `#button` slot keep all of it.
- The link popover (`Mod-k` or the link button) is a labelled group; its URL field has a `for`/`id` label. An unsafe
  URL is reported with `aria-invalid` and a described error message. A URL inserted at a collapsed caret is linked and
  the caret is placed after the new link.
- Focus stays visible in forced-colors mode (Windows High Contrast): buttons, the URL field and the editor get a
  transparent outline next to the focus ring, which forced colors paint.
- Toolbar buttons do not take the editor selection away (`mousedown` is prevented).
- The e2e suite runs axe on the themed editor in light, dark, readonly and popover states, with 0 violations.

## Testing

`@einhasad-vue/vue-wysiwyg/testing` holds the helpers the library's own tests use. It imports nothing, neither a test
runner nor Vue, so it works in Vitest or Jest with jsdom or happy-dom and in a real browser. `import` loads an ES module
and `require` a CommonJS build with its own types, so Jest and Playwright projects without `"type": "module"` load it
too. All helpers are tested on jsdom and happy-dom, `dispatchPaste` also in Chromium, Firefox and WebKit. It is 0.8 kB
and is not part of an app bundle.

| Helper                                                     | What it does                                                                                                                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setCaret(node, offset = 0)`                               | puts the caret at `offset` in `node`                                                                                                                                  |
| `setSelection(startNode, startOffset, endNode, endOffset)` | selects from one point to another                                                                                                                                     |
| `selectContents(node)`                                     | selects everything inside `node`                                                                                                                                      |
| `typeText(target, text)`                                   | types `text` at the caret of the editor element `target`: one `beforeinput` and one `input` event per character, so a character limit and Markdown shortcuts run      |
| `dispatchPaste(target, data)`                              | dispatches a `paste` event on `target`; returns `true` when a handler, such as the editor, took the paste                                                             |
| `flushSelection()`                                         | announces the selection and resolves after the next animation frame, when the editor has read it and the toolbar or `useEditorState` shows the state of the new caret |

```ts
import { createEditor } from '@einhasad-vue/vue-wysiwyg'
import { starterKit } from '@einhasad-vue/vue-wysiwyg/modules'
import {
  dispatchPaste,
  flushSelection,
  selectContents,
  setCaret,
  typeText,
} from '@einhasad-vue/vue-wysiwyg/testing'

const editor = createEditor({
  element: document.body.appendChild(document.createElement('div')),
  content: '<p>Hello</p>',
  modules: starterKit(),
})
const boldAtCaret: boolean[] = []
editor.on('selection', () => boldAtCaret.push(editor.isActive('bold')))

setCaret(editor.root.querySelector('p')?.firstChild as Text, 5)
typeText(editor.root, ' world')
dispatchPaste(editor.root, '<b onclick="alert(1)">!</b>')
console.log(editor.getHTML()) // <p>Hello world<strong>!</strong></p>

selectContents(editor.root.querySelector('strong') as Element)
await flushSelection()
console.log(boldAtCaret.at(-1)) // true
```

- For a mounted `<WysiwygEditor>` the `target` is its textbox, `wrapper.get('[role="textbox"]').element` in Vue Test
  Utils after one `await nextTick()`; `update:modelValue` carries what was typed and pasted, and after
  `await flushSelection()` the buttons of `EditorToolbar` show the state of the new selection.
- `data` of `dispatchPaste` is an HTML string, pasted as `text/html` with its text as `text/plain`, or an object of
  clipboard types such as `{ 'text/plain': 'https://example.com' }`.
- `typeText` replaces a selection that is inside one block, throws when the caret is not inside `target`, and does not
  press keys such as Enter or Backspace.
- The selection helpers also dispatch `selectionchange`, which a test DOM does not always do by itself. The editor
  reads the selection in the next animation frame, so `await flushSelection()` before you assert on state that follows
  the caret. With fake timers `requestAnimationFrame` is a fake timer too: run the timers
  (`await vi.runAllTimersAsync()`) instead of awaiting `flushSelection()`.

`dispatchPaste` uses nothing outside its own body, so Playwright can send it to the page:

```ts
import { expect, test } from '@playwright/test'
import { dispatchPaste } from '@einhasad-vue/vue-wysiwyg/testing'

test('pasted HTML is cleaned', async ({ page }) => {
  await page.goto('/notes/new')
  const editor = page.getByRole('textbox', { name: 'Notes' })
  await editor.click()
  await editor.evaluate(dispatchPaste, '<p onclick="alert(1)">Hello <b>world</b></p>')
  await expect(editor.locator('strong')).toHaveText('world')
})
```

## Browser support

Current Chrome, Edge, Firefox and Safari, desktop and iOS. The build targets ES2022 and needs Input Events Level 2
(`beforeinput`): about Chrome and Edge 94+, Firefox 93+ and Safari 16.4+. Every change runs the e2e tests on Chromium,
Firefox and WebKit. Android keyboards and IMEs are checked by hand with the device checklist in
[CONTRIBUTING.md](./CONTRIBUTING.md); composition input is never cancelled, and the DOM is not normalized while
composing.

## Comparison

| Editor (gzip, typical setup) | Model                  | Sanitizer built in      | Markdown in/out | Vue 3 binding | License      |
| ---------------------------- | ---------------------- | ----------------------- | --------------- | ------------- | ------------ |
| **vue-wysiwyg** (9.6 kB)     | DOM + schema normalize | allow-list rebuild, URL | built in        | official      | MIT          |
| Tiptap 3 (124 kB)            | ProseMirror document   | schema only             | extension       | official      | MIT          |
| Lexical (83 kB)              | own editor state       | node types only         | package         | community     | MIT          |
| Quill 2 (60 kB)              | Delta and blots        | format allow-list       | no              | community     | BSD-3-Clause |
| Squire (18.5 kB)             | DOM                    | bring your own          | no              | no            | MIT          |
| Pell (1.6 kB)                | DOM + `execCommand`    | no                      | no              | Vue 2 only    | MIT          |

Competitor sizes were measured on 2026-11-16 with esbuild (bundled, minified) and gzip -9: Tiptap with StarterKit,
Lexical with rich-text, history, html and list. Choose a model-based editor when you need tables, collaboration or a
JSON document.

## License

[MIT](./LICENSE). No API key, no telemetry, no paid tier.
