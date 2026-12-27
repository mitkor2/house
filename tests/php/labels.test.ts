import { expect, it } from 'vitest'
import { ENTITY_LABEL } from '../../src/app/admin/settings/audit/labels'
import * as labels from '../../src/domain/labels'
import { TEMPLATES } from '../../src/domain/messages'
import { callSync } from './bridge'

it('PHP shows the same words as TypeScript', () => {
  for (const [name, words] of Object.entries(labels)) expect(callSync(`domain/labels.${name}`), name).toEqual(words)
  expect(callSync('domain/messages.TEMPLATES')).toEqual(TEMPLATES)
  expect(callSync('server/pages/settings.AUDIT_ENTITIES')).toEqual(Object.keys(ENTITY_LABEL))
})
