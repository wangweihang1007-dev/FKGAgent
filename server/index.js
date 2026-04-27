import express from 'express'
import cors from 'cors'
import { initDB, saveToDiskSync } from './db.js'
import graphsRouter from './routes/graphs.js'
import messagesRouter from './routes/messages.js'
import filesRouter from './routes/files.js'

const app = express()
const PORT = process.env.PORT || 3001

app.use(cors())
app.use(express.json({ limit: '50mb' }))

app.use('/api/graphs', graphsRouter)
app.use('/api/messages', messagesRouter)
app.use('/api/files', filesRouter)

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' })
})

// SMART LLM Proxy - Autodetects streaming based on response headers
app.post('/api/proxy/llm', async (req, res) => {
  const { url, headers, body } = req.body

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': headers.Authorization || headers.authorization || ''
      },
      body: JSON.stringify(body)
    })

    const contentType = response.headers.get('content-type') || ''
    
    // If the provider returned a stream, we MUST stream it back
    if (contentType.includes('text/event-stream') || body.stream === true) {
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        res.write(chunk)
      }
      return res.end()
    }

    // Otherwise return as standard JSON
    const data = await response.json()
    res.status(response.status).json(data)

  } catch (e) {
    console.error('[Proxy Error]', e.message)
    if (!res.headersSent) {
      res.status(500).json({ error: e.message })
    } else {
      res.end()
    }
  }
})

// Init DB then start server
initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`[zstp-server] Running on http://localhost:${PORT}`)
  })
}).catch(err => {
  console.error('[zstp-server] Failed to initialize database:', err)
  process.exit(1)
})

// Save DB to disk on exit
process.on('SIGINT', () => {
  saveToDiskSync()
  process.exit(0)
})
process.on('SIGTERM', () => {
  saveToDiskSync()
  process.exit(0)
})
