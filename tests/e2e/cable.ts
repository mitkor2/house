import http from 'node:http'
import net from 'node:net'
import type { AddressInfo } from 'node:net'

/**
 * HTTP proxy between the browser and the app that can be unplugged. Unlike setOffline() it also cuts the service
 * worker, survives a browser restart, and can lose an answer after the server has done the work.
 */
export async function startCable() {
  let plugged = true
  let loseAnswers = 0
  const lost: string[] = []
  const sockets = new Set<net.Socket>()
  const server = http.createServer((req, res) => {
    if (!plugged) return void req.socket.destroy()
    const url = new URL(req.url!)
    const out = http.request({ host: url.hostname, port: url.port, path: url.pathname + url.search, method: req.method, headers: req.headers }, (r) => {
      if (loseAnswers > 0 && req.method === 'POST' && url.pathname.startsWith('/api/')) {
        loseAnswers -= 1
        lost.push(url.pathname)
        r.resume().on('end', () => req.socket.destroy())
        return
      }
      res.writeHead(r.statusCode!, r.headers)
      r.pipe(res)
    })
    out.on('error', () => req.socket.destroy())
    req.pipe(out)
  })
  // `next dev` hydrates only after its WebSocket opens.
  server.on('connect', (req, socket) => {
    if (!plugged) return void socket.destroy()
    const [host, port] = req.url!.split(':')
    const out = net.connect(Number(port), host, () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); out.pipe(socket).pipe(out) })
    out.on('error', () => socket.destroy())
    socket.on('error', () => out.destroy()).on('close', () => out.destroy())
  })
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); if (!plugged) s.destroy() })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    unplug() { plugged = false; for (const s of sockets) s.destroy() },
    plug() { plugged = true },
    loseNextAnswers(n: number) { loseAnswers = n },
    lost,
    close: () => { for (const s of sockets) s.destroy(); server.close() },
  }
}
