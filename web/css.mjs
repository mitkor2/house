import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
const from = path.resolve(import.meta.dirname, '../src/app/globals.css')
const r = await postcss([tailwind({ base: path.resolve(import.meta.dirname, '../src'), optimize: { minify: true } })]).process(readFileSync(from, 'utf8'), { from, to: process.argv[2] })
writeFileSync(process.argv[2], r.css)
