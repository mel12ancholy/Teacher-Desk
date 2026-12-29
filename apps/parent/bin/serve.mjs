#!/usr/bin/env node
/**
 * Teacher Desk standalone frontend static server + /api and /health reverse proxy.
 * Zero third-party dependencies (Node built-ins only).
 *
 * Usage:
 *   node bin/serve.mjs [--host 0.0.0.0] [--port 5174] [--api-target http://127.0.0.1:8001]
 *
 * Environment:
 *   PORT / HOST        listen address (defaults: 5174 and 0.0.0.0)
 *   API_TARGET         backend origin to proxy /api and /health to
 *   DIST_DIR           directory containing index.html (default: ../dist relative to bin/)
 */
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_DIST = path.resolve(SCRIPT_DIR, '..', 'dist')
const DEFAULT_PORT = 5174

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const eq = arg.indexOf('=')
    if (eq !== -1) {
      opts[arg.slice(2, eq)] = arg.slice(eq + 1)
    } else {
      const key = arg.slice(2)
      if (key === 'help') {
        opts.help = true
      } else if (i + 1 < argv.length) {
        opts[key] = argv[++i]
      }
    }
  }
  return opts
}

function safeDecodePathname(urlString) {
  try {
    const u = new URL(urlString || '/', 'http://localhost')
    return { pathname: decodeURIComponent(u.pathname), search: u.search }
  } catch {
    return null
  }
}

function sendSimple(res, statusCode, message, contentType = 'text/plain; charset=utf-8') {
  if (res.headersSent) {
    res.destroy()
    return
  }
  res.writeHead(statusCode, { 'Content-Type': contentType, 'Cache-Control': 'no-store' })
  res.end(message)
}

function shouldProxy(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health'
}

export function createServer(options = {}) {
  const distRoot = path.resolve(options.distDir || process.env.DIST_DIR || DEFAULT_DIST)
  const apiTargetRaw = options.apiTarget || process.env.API_TARGET || 'http://127.0.0.1:8001'
  let apiTarget
  try {
    apiTarget = new URL(apiTargetRaw)
  } catch {
    throw new Error(`Invalid API_TARGET: ${apiTargetRaw}`)
  }
  const isHttps = apiTarget.protocol === 'https:'
  const transport = isHttps ? https : http

  const server = http.createServer((req, res) => {
    const parsed = safeDecodePathname(req.url)
    if (!parsed) {
      sendSimple(res, 400, 'Bad Request')
      return
    }
    const { pathname, search } = parsed

    if (shouldProxy(pathname)) {
      const targetPath =
        (apiTarget.pathname === '/' ? '' : apiTarget.pathname.replace(/\/$/, '')) + pathname + search
      const headers = { ...req.headers }
      delete headers.connection
      headers.host = apiTarget.host
      headers['x-forwarded-host'] = req.headers.host || ''
      headers['x-forwarded-proto'] = 'http'
      const clientIp = req.socket?.remoteAddress || ''
      headers['x-forwarded-for'] = headers['x-forwarded-for']
        ? `${headers['x-forwarded-for']}, ${clientIp}`
        : clientIp

      const proxyReq = transport.request(
        {
          protocol: apiTarget.protocol,
          hostname: apiTarget.hostname,
          port: apiTarget.port || (isHttps ? 443 : 80),
          method: req.method,
          path: targetPath || '/',
          headers,
          timeout: 60000,
        },
        (proxyRes) => {
          const resHeaders = { ...proxyRes.headers }
          // Node's http client de-chunks responses; let Node apply its own framing.
          delete resHeaders['transfer-encoding']
          delete resHeaders.connection
          res.writeHead(proxyRes.statusCode || 502, resHeaders)
          proxyRes.pipe(res)
          proxyRes.on('error', () => res.destroy())
        },
      )

      proxyReq.on('timeout', () => proxyReq.destroy(new Error('proxy timeout')))
      proxyReq.on('error', (err) => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
        }
        res.end(JSON.stringify({ detail: 'Bad Gateway', error: err.code || 'proxy_error' }))
      })
      req.on('aborted', () => proxyReq.destroy())
      req.pipe(proxyReq)
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendSimple(res, 405, 'Method Not Allowed')
      return
    }

    const distWithSep = distRoot.endsWith(path.sep) ? distRoot : distRoot + path.sep
    let relativePath = pathname.replace(/^\/+/, '')
    if (relativePath === '') relativePath = 'index.html'

    let candidate = path.resolve(distRoot, relativePath)
    if (candidate !== distRoot && !candidate.startsWith(distWithSep)) {
      sendSimple(res, 404, 'Not Found')
      return
    }

    const trySendFile = (filePath, isIndex) => {
      fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
          // SPA fallback for non-asset routes (assets 404 cleanly)
          const isAsset =
            pathname === '/assets' || pathname.startsWith('/assets/') || pathname.startsWith('/static/')
          if (!isAsset && !isIndex) {
            const indexPath = path.join(distRoot, 'index.html')
            trySendFile(indexPath, true)
            return
          }
          sendSimple(res, 404, 'Not Found')
          return
        }
        const ext = path.extname(filePath).toLowerCase()
        const contentType = MIME_TYPES[ext] || 'application/octet-stream'
        const headers = {
          'Content-Type': contentType,
          'Content-Length': stat.size,
          'Cache-Control': isIndex
            ? 'no-cache'
            : pathname.startsWith('/assets/')
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=3600',
        }
        res.writeHead(200, headers)
        if (req.method === 'HEAD') {
          res.end()
          return
        }
        const stream = fs.createReadStream(filePath)
        stream.on('error', () => res.destroy())
        stream.pipe(res)
      })
    }

    // If pathname points at a directory, look for its index.html via callback
    fs.stat(candidate, (err, stat) => {
      if (!err && stat.isDirectory()) {
        candidate = path.join(candidate, 'index.html')
      }
      trySendFile(candidate, relativePath === 'index.html')
    })
  })

  return server
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('Usage: node bin/serve.mjs [--host H] [--port N] [--api-target URL] [--dist DIR]')
    process.exit(0)
  }
  const host = args.host || process.env.HOST || '0.0.0.0'
  const port = Number(args.port || process.env.PORT || DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Invalid port: ${args.port}`)
    process.exit(1)
  }
  const distDir = args.dist || process.env.DIST_DIR || DEFAULT_DIST
  let server
  try {
    server = createServer({
      distDir,
      apiTarget: args['api-target'] || process.env.API_TARGET,
    })
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
  server.on('error', (err) => {
    console.error(`[teacher-desk-parent] server error: ${err.message}`)
    process.exit(1)
  })
  server.listen(port, host, () => {
    const addr = server.address()
    const boundPort = typeof addr === 'object' && addr ? addr.port : port
    console.log(
      `[teacher-desk-parent] serving ${path.resolve(distDir)} on http://${host}:${boundPort} (API_TARGET=${args['api-target'] || process.env.API_TARGET || 'http://127.0.0.1:8001'})`,
    )
  })
  const shutdown = () => {
    server.close(() => process.exit(0))
    server.closeAllConnections?.()
    setTimeout(() => process.exit(0), 3000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
