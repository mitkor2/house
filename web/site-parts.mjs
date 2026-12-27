/**
 * Parts of the public site that hold no data from the database, drawn once by the same React components and kept as HTML:
 * php/src/site puts them in its pages, so search engines and browsers without scripts get the whole text.
 */
import path from 'node:path'
import { build } from 'esbuild'

const ENTRY = `
import { renderToStaticMarkup as html } from 'react-dom/server'
import { Icon } from '@/components/icons'
import { Logo, Notice, Ruler, buttonClass } from '@/components/ui'
import SamplePage from '@/app/(site)/primeren-doklad/page'
import { SAMPLE } from '@/app/(site)/sample'
import { SampleCounts, SampleFinding } from '@/app/(site)/sample-parts'
const icon = (name, className) => html(<Icon name={name} className={className} />)
const icons = {}
for (const [name, className] of [['phone'], ['next', 'size-4'], ['check', 'mt-0.5 size-5 text-sev-green'], ['down', 'size-5 text-sand-dark transition-transform duration-200 group-open:rotate-180'],
  ...['clock', 'shield', 'tag', 'lock'].map((n) => [n, 'size-6 text-sand-dark']), ...['drop', 'plug', 'window', 'measure'].map((n) => [n, 'size-6'])]) icons[name] = icon(name, className)
export default {
  icons, logo: html(<Logo className="h-11 sm:h-14" />), logoLight: html(<Logo light className="h-12" />), ruler: html(<Ruler className="opacity-60" />),
  button: { primary: buttonClass('primary'), secondary: buttonClass('secondary') },
  draft: html(<Notice tone="warn"><strong>Чернова, за преглед от юрист.</strong> Текстът още не е окончателен.</Notice>),
  sample: { property: SAMPLE.property, counts: html(<SampleCounts />), finding: html(<SampleFinding f={SAMPLE.findings[0]} />), page: html(<SamplePage />) },
}`
const STUBS = {
  'next/link': `export default ({ href, ...p }) => <a href={href} {...p} />`,
  './book': `import { ButtonLink } from '@/components/ui'\nexport const Book = ({ className }) => <ButtonLink href="/zayavi" className={className}>Заяви оглед</ButtonLink>`,
}
/** @returns the source of a PHP file that returns the parts as an array */
export async function siteParts(root) {
  const r = await build({
    stdin: { contents: ENTRY, loader: 'tsx', resolveDir: root }, bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', charset: 'utf8', logLevel: 'warning',
    alias: { '@': path.join(root, 'src') }, define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^(next\/link|\.\.?\/book)$/ }, (a) => ({ path: a.path.replace('../', './'), namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'tsx', resolveDir: root }))
    } }],
  })
  const m = { exports: {} }
  const { createRequire } = await import('node:module')
  new Function('module', 'exports', 'require', r.outputFiles[0].text)(m, m.exports, createRequire(path.join(root, 'package.json')))
  return `<?php return json_decode('${JSON.stringify(m.exports.default).replace(/[\\']/g, '\\$&')}', true);\n`
}
