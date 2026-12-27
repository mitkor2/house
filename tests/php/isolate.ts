import { beforeAll } from 'vitest'
import { call, resetBrowser } from './bridge'

beforeAll(async () => { resetBrowser(); await call('reset') })
