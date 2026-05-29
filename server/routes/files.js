import { Router } from 'express'
import { getDB, saveToDisk } from '../db.js'
import { getGlobalKnowledge, executeCustomCypher } from '../neo4jSearcher.js'

const router = Router()

// ── Embedding Helpers ───────────────────────────────────────

/**
 * Fetch embeddings from the local GTE Python service (port 3002)
 */
async function getEmbedding(texts) {
  const res = await fetch('http://localhost:3002/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts })
  });
  if (!res.ok) {
    throw new Error(`Embedding service returned status ${res.status}`);
  }
  const data = await res.json();
  return data.embeddings;
}

/**
 * Calculate Cosine Similarity between two numeric vectors
 */
function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0.0 || normB === 0.0) return 0.0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Chunk text into smaller blocks using a sliding window
 */
function chunkText(text, size = 350, overlap = 50) {
  const chunks = [];
  if (!text) return chunks;
  
  // Standardize paragraph breaks
  const paragraphs = text.split(/\n+/).map(p => p.trim()).filter(Boolean);
  
  let currentChunk = "";
  for (const para of paragraphs) {
    if ((currentChunk + para).length <= size) {
      currentChunk += (currentChunk ? "\n" : "") + para;
    } else {
      if (currentChunk) {
        chunks.push(currentChunk);
      }
      // If paragraph is larger than chunk size, split it by sliding window
      if (para.length > size) {
        let i = 0;
        while (i < para.length) {
          const slice = para.slice(i, i + size).trim();
          if (slice) chunks.push(slice);
          i += size - overlap;
        }
        currentChunk = "";
      } else {
        currentChunk = para;
      }
    }
  }
  if (currentChunk) {
    chunks.push(currentChunk);
  }
  return chunks;
}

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

router.post('/:graphId', async (req, res) => {
  const { id, fileName, fileType, fileSize, content } = req.body
  const graphId = req.params.graphId
  const db = getDB()
  const timestamp = Date.now()

  try {
    // 1. Insert main file
    db.run(
      'INSERT INTO files (id, graphId, fileName, fileType, fileSize, content, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, graphId, fileName, fileType, fileSize, content, timestamp]
    )

    // 2. Perform text chunking & calculate local GTE embeddings
    try {
      const chunks = chunkText(content, 350, 50);
      if (chunks.length > 0) {
        console.log(`[GTE-Embedding] Generating embeddings for ${chunks.length} chunks of file: ${fileName}...`);
        const embeddings = await getEmbedding(chunks);
        
        for (let i = 0; i < chunks.length; i++) {
          const chunkId = `${id}_chunk_${i}`;
          const chunkTextVal = chunks[i];
          const embeddingStr = JSON.stringify(embeddings[i]);
          
          db.run(
            'INSERT INTO file_chunks (id, fileId, graphId, chunkIndex, content, embedding) VALUES (?, ?, ?, ?, ?, ?)',
            [chunkId, id, graphId, i, chunkTextVal, embeddingStr]
          );
        }
        console.log(`[GTE-Embedding] Successfully saved ${chunks.length} chunks for: ${fileName}`);
      }
    } catch (embErr) {
      console.warn('[GTE-Embedding] Failed to compute local embeddings (falling back gracefully):', embErr.message);
    }

    saveToDisk()
    res.json({ id, fileName })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.delete('/detail/:fileId', (req, res) => {
  const db = getDB()
  try {
    // Delete file and its chunks
    db.run(`DELETE FROM files WHERE id = '${req.params.fileId}'`)
    db.run(`DELETE FROM file_chunks WHERE fileId = '${req.params.fileId}'`)
    saveToDisk()
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── Search file content for RAG ─────────────────────────────

router.post('/:graphId/search', async (req, res) => {
  try {
    const { keywords = [], cypherQuery = "", query = "" } = req.body
    const graphId = req.params.graphId
    if (keywords.length === 0 && !cypherQuery && !query) {
      return res.json({ results: [], globalKnowledge: "" })
    }

    const searchQueryText = query || keywords.join(' ');
    let results = [];
    let usedVectorSearch = false;

    // 1. Try semantic vector search using GTE embedding
    try {
      console.log(`[GTE-Search] Query: "${searchQueryText}"`);
      const queryEmbeddings = await getEmbedding([searchQueryText]);
      const queryVec = queryEmbeddings[0];

      const db = getDB();
      const rows = db.exec(`SELECT id, fileId, content, embedding FROM file_chunks WHERE graphId = '${graphId}'`);
      
      if (rows.length > 0) {
        const chunks = rows[0].values.map(v => ({
          id: v[0],
          fileId: v[1],
          content: v[2],
          embedding: JSON.parse(v[3])
        }));

        // Calculate cosine similarities
        const scoredChunks = chunks.map(chunk => {
          const score = cosineSimilarity(queryVec, chunk.embedding);
          return { ...chunk, score };
        });

        // Filter and sort chunks (cosine similarity > 0.35)
        const matchedChunks = scoredChunks
          .filter(c => c.score > 0.35)
          .sort((a, b) => b.score - a.score);

        if (matchedChunks.length > 0) {
          const fileIdToNameMap = new Map();
          const fileRows = db.exec(`SELECT id, fileName FROM files WHERE graphId = '${graphId}'`);
          if (fileRows.length > 0) {
            fileRows[0].values.forEach(v => fileIdToNameMap.set(v[0], v[1]));
          }

          // Return top 8 semantic chunks
          results = matchedChunks.slice(0, 8).map(c => ({
            id: c.fileId,
            fileName: fileIdToNameMap.get(c.fileId) || '未知文档',
            score: c.score,
            snippet: c.content
          }));
          usedVectorSearch = true;
          console.log(`[GTE-Search] Successfully retrieved ${results.length} semantic chunks.`);
        }
      }
    } catch (vectorErr) {
      console.warn('[GTE-Search] Offline or error (falling back to keyword match):', vectorErr.message);
    }

    // 2. Exact keyword matching fallback (when GTE is offline)
    if (!usedVectorSearch && keywords.length > 0) {
      const db = getDB()
      const rows = db.exec(`SELECT id, fileName, content FROM files WHERE graphId = '${graphId}'`)
      
      let files = []
      if (rows.length > 0) {
        files = rows[0].values.map(v => ({ id: v[0], fileName: v[1], content: v[2] }))
      }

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
    }

    // 3. Fetch global background knowledge from Neo4j (using cypher or keyword)
    let globalKnowledge = ""
    try {
      if (cypherQuery) {
        console.log('[Server] Executing custom Cypher:', cypherQuery)
        globalKnowledge = await executeCustomCypher(cypherQuery)
      } else {
        globalKnowledge = await getGlobalKnowledge(keywords)
      }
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

// ── Deterministic Financial Ratios Tool ──
router.get('/:graphId/ratios/:companyName', (req, res) => {
  const { graphId, companyName } = req.params;
  const db = getDB();
  const rows = db.exec(`SELECT content FROM files WHERE graphId = '${graphId}'`);
  if (rows.length === 0) {
    return res.json({ error: "未找到上传的年报文档，无法计算财务比率。" });
  }

  // Combine all texts
  const fullText = rows[0].values.map(v => v[0]).join('\n');

  // Helper to extract a number near a financial keyword in the company context
  function extractFinancialValue(text, keyword, company) {
    const regexStr = `${keyword}\\s*[:：=]?\\s*([\\d\\.,]+)\\s*(元|万元|亿元|万|亿)?`;
    const regex = new RegExp(regexStr, 'i');
    
    const match = text.match(regex);
    if (!match) return null;
    
    let value = parseFloat(match[1].replace(/,/g, ''));
    const unit = match[2] || '';
    
    // Normalize to Yuan
    if (unit.includes('亿')) value *= 100000000;
    else if (unit.includes('万')) value *= 10000;
    
    return value;
  }

  const assets = extractFinancialValue(fullText, '(资产总额|总资产)', companyName);
  const liabilities = extractFinancialValue(fullText, '(负债总额|总负债)', companyName);
  const revenue = extractFinancialValue(fullText, '营业收入', companyName);
  const netProfit = extractFinancialValue(fullText, '净利润', companyName);

  if (!assets && !liabilities && !revenue && !netProfit) {
    return res.json({
      success: true,
      result: `=== ${companyName} 确定性财务风控筛查 ===\n在年报中未检索到 ${companyName} 的具体资产、负债或收入项目数字。请上传包含具体财务报表数值的文档。\n`
    });
  }

  const formatMoney = (val) => {
    if (!val) return '未知';
    if (val >= 100000000) return `${(val / 100000000).toFixed(2)} 亿元`;
    if (val >= 10000) return `${(val / 10000).toFixed(2)} 万元`;
    return `${val.toFixed(2)} 元`;
  };

  const ratioList = [];
  ratioList.push(`- 资产总额: ${formatMoney(assets)}`);
  ratioList.push(`- 负债总额: ${formatMoney(liabilities)}`);
  ratioList.push(`- 营业收入: ${formatMoney(revenue)}`);
  ratioList.push(`- 净利润: ${formatMoney(netProfit)}`);

  if (assets && liabilities) {
    const alRatio = (liabilities / assets) * 100;
    ratioList.push(`- 资产负债率: ${alRatio.toFixed(2)}% ${alRatio > 70 ? '⚠️ (高杠杆警戒线以上)' : '✅ (安全区间)'}`);
  }
  if (revenue && netProfit) {
    const npmRatio = (netProfit / revenue) * 100;
    ratioList.push(`- 净利润率: ${npmRatio.toFixed(2)}% ${npmRatio < 5 ? '⚠️ (盈利能力偏弱)' : '✅ (盈利能力良好)'}`);
  }

  res.json({
    companyName,
    success: true,
    result: `=== ${companyName} 确定性财务风控筛查 ===\n${ratioList.join('\n')}\n`
  });
});

// ── Web News Search Tool (Bocha AI Search API with Bing Crawler Fallback) ──
router.get('/websearch/:companyName', async (req, res) => {
  const { companyName } = req.params;
  const bochaApiKey = process.env.BOCHA_API_KEY || ""; // Developer can set this in their environment
  
  if (bochaApiKey) {
    console.log(`[Web Search] Using Bocha AI Search API for: "${companyName}"`);
    try {
      const response = await fetch('https://api.bochaai.com/v1/web-search', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${bochaApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          query: `${companyName} 风险 舆情 诉讼 预警`,
          freshness: 'noLimit',
          summary: true
        })
      });
      
      if (response.ok) {
        const data = await response.json();
        const pages = data.data?.webPages?.value || [];
        const matches = pages.slice(0, 5).map((page, idx) => {
          return `- 新闻 #${idx + 1}: ${page.name}\n  链接: ${page.url}\n  摘要: ${page.snippet || '无摘要'}`;
        });
        
        const resultText = matches.join('\n\n') || "未搜索到该企业相关的实时风险舆情与新闻。";
        return res.json({
          companyName,
          success: true,
          result: `=== 博查 AI 实时风控舆情检索 ===\n${resultText}\n`
        });
      } else {
        console.warn(`[Web Search] Bocha API returned HTTP ${response.status}, falling back to Bing...`);
      }
    } catch (bochaErr) {
      console.warn('[Web Search] Bocha Search API failed, falling back to Bing:', bochaErr.message);
    }
  }

  // Fallback to Bing Crawler Scraper
  try {
    const query = `${companyName} 风险 诉讼 预警 新闻`;
    const url = `https://cn.bing.com/search?q=${encodeURIComponent(query)}`;
    
    console.log(`[Web Search] Fetching Bing for: "${query}"`);
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error(`Bing returned HTTP ${response.status}`);
    const html = await response.text();

    const matches = [];
    const itemRegex = /<h2[^>]*>\s*<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    
    let match;
    let count = 0;
    while ((match = itemRegex.exec(html)) !== null && count < 5) {
      const url = match[1];
      const title = match[2].replace(/<[^>]+>/g, '').trim();
      
      // Try to capture adjacent caption snippet if possible, otherwise keep it simple
      const snippetStart = html.indexOf(url);
      let snippet = "无摘要";
      if (snippetStart !== -1) {
        const snippetSearchArea = html.substring(snippetStart, snippetStart + 1500);
        const pMatch = snippetSearchArea.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (pMatch) {
          snippet = pMatch[1].replace(/<[^>]+>/g, '').trim();
        }
      }
      
      matches.push(`- 新闻 #${count + 1}: ${title}\n  链接: ${url}\n  摘要: ${snippet}`);
      count++;
    }

    const resultText = matches.join('\n\n') || "未搜索到该企业相关的实时风险舆情与新闻。";
    res.json({
      companyName,
      success: true,
      result: `=== Bing 实时风控舆情检索 ===\n${resultText}\n`
    });
  } catch (e) {
    console.warn('[Web Search] Bing crawler error:', e.message);
    res.status(500).json({ error: e.message, result: `实时舆情检索失败: ${e.message}` });
  }
});

export default router
