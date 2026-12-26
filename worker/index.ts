import 'dotenv/config'
import { registerJobs } from '@/server/jobs'

await registerJobs()
