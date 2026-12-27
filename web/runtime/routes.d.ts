declare module 'hc:routes' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Load = () => Promise<any>
  export const layouts: Load[]
  export const notFounds: Load[]
  export const notFoundPrefixes: string[]
  export const routes: Record<string, { page: Load; layouts: number[]; notFound: number }>
}
