import { expect, it } from 'vitest'
import * as labels from '../../src/domain/labels'
import { callSync } from './bridge'

it('PHP shows the same words as TypeScript', () => {
  for (const [name, words] of Object.entries(labels)) expect(callSync(`domain/labels.${name}`), name).toEqual(words)
})
