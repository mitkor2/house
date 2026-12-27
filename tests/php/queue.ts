/** PHP has already written the job; tests that care replace this with a mock. */
export const enqueue = async (..._a: unknown[]) => {}
/** Nothing to stop: the PHP queue is a table. */
export const boss = async () => ({ stop: async () => {} })
