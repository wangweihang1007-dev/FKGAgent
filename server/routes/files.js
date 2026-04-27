import { Router } from 'express'
import { getDB, saveToDisk } from '../db.js'
import { getGlobalKnowledge } from '../neo4jSearcher.js'

const router = Router()

// ── File Management ─────────────────────────────────────────

router.get('/:graphId', (req, res) => {
  const db = getDB()
  const rows = db.exec(`SELECT id, fileName, fileType, fileSize, timestamp FROM files WHERE graphId = '${req.params.graphId}' ORDER BY timestamp DESC`)
  if (rows.length === 0) return res.json([])
  
  const columns = rows[0].columns
  const values = rows[0].values
  res.json(values.map(v => {
    const obj = {}
    columns.forEach((col, i) => obj[col] = v[i])
    return obj
  }))
})

router.get('/detail/:fileId', (req, res) => {
  const db = getDB()
  const rows = db.exec(`SELECT * FROM files WHERE id = '${req.params.fileId}'`)
  if (rows.length === 0) return res.status(404).json({ error: 'File not found' })
  
  const columns = rows[0].columns
  const values = rows[0].values[0]
  const obj = {}
  columns.forEach((col, i) => obj[col] = values[i])
  res.json(obj)
})

router.post('/:graphId', (req, res) => {
  const { id, fileName, fileType, fileSize, content } = req.body
  const graphId = req.params.graphId
  const db = getDB()
  const timestamp = Date.now()

  try {
    db.run(
      'INSERT INTO files (id, graphId, fileName, fileType, fileSize, content, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, graphId, fileName, fileType, fileSize, content, timestamp]
    )
    saveToDisk()
    res.json({ id, fileName })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.delete('/detail/:fileId', (req, res) => {
  const db = getDB()
  try {
    db.run(`DELETE FROM files WHERE id = '${req.params.fileId}'`)
    saveToDisk()
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── Search file content for RAG ─────────────────────────────

router.post('/:graphId/search', async (req, res) => {
  try {
    const { keywords = [] } = req.body
    const graphId = req.params.graphId
    if (keywords.length === 0) return res.json([])

    const db = getDB()
    const rows = db.exec(`SELECT id, fileName, content FROM files WHERE graphId = '${graphId}'`)
    
    let files = []
    if (rows.length > 0) {
      files = rows[0].values.map(v => ({ id: v[0], fileName: v[1], content: v[2] }))
    }
    
    const results = []

    for (const file of files) {
      const content = file.content.toLowerCase()
      let score = 0
      const matches = []

      for (const kw of keywords) {
        const kwLower = kw.toLowerCase()
        if (content.includes(kwLower)) {
          score += 1
          
          // Extract snippet
          const idx = content.indexOf(kwLower)
          const start = Math.max(0, idx - 100)
          const end = Math.min(content.length, idx + 100)
          matches.push(file.content.slice(start, end))
        }
      }

      if (score > 0) {
        results.push({
          id: file.id,
          fileName: file.fileName,
          score,
          snippet: matches[0] // take first match snippet
        })
      }
    }

    results.sort((a, b) => b.score - a.score)
    
    // Fetch global background knowledge from Neo4j
    let globalKnowledge = ""
    try {
      globalKnowledge = await getGlobalKnowledge(keywords)
    } catch (e) {
      console.warn('[Server] Neo4j background search failed:', e.message)
    }

    res.json({
      results: results.slice(0, 10),
      globalKnowledge
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

export default router
