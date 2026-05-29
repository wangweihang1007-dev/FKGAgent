import { callLLM } from './llmApiService'

/**
 * Translate user's natural language wind-control queries into Neo4j Cypher queries.
 * @param {string} query       User's natural language question
 * @param {Array} keywords     Extracted company/entity keywords
 * @param {object} settings   Settings store (apiEndpoint, apiKey, etc.)
 * @returns {string}           Cypher query string or empty if not graph-related
 */
export async function translateToCypher(query, keywords, settings) {
  if (!keywords || keywords.length === 0) return ""

  // Only run translator if the query relates to connections, paths, graphs, guarantees, or ownerships
  const graphBuzzwords = ['关系', '关联', '路径', '担保', '互保', '控制', '穿透', '股权', '持股', '链路', '控股', '投资'];
  const isGraphRelated = graphBuzzwords.some(word => query.includes(word));
  if (!isGraphRelated) {
    return "";
  }

  // Pre-process keywords: make sure they are strings and cleaned
  const cleanKeywords = keywords.map(k => k.trim()).filter(Boolean);
  if (cleanKeywords.length === 0) return "";

  const systemPrompt = `你是一个优秀的 Neo4j Cypher 语句翻译专家。你的任务是根据用户关于金融风控的提问和关键词，生成一句且仅能生成一句高效、准确、安全的 Cypher 查询语句。

【图数据库 schema 规范】:
- 节点：所有节点都是 Entity，属性 id 为实体名称（例如：(n {id: '腾讯'}) ）。
- 关系：常见的关系类型有：'控股'、'担保'、'投资'、'关联'、'交易'、'借贷'、'供货'。关系方向建议为单向，查询时可省略方向（如 -(r)- ）。

【生成规则】:
1. 你必须只返回纯文本的 Cypher 语句，不要用 markdown 的 \`\`\` 包裹，不要有任何解释性文字或标点。
2. 绝对不能生成写操作（如 CREATE, MERGE, SET, DELETE, DROP, CALL），必须全是只读的 MATCH, RETURN 查询。
3. 充分利用用户提取出的核心实体关键词：${JSON.stringify(cleanKeywords)}。
4. 针对不同类型的风控提问，你可以生成以下几种经典查询结构：
   - 寻找两家公司之间的隐秘关联路径（1-4层）：
     MATCH p=allShortestPaths((a {id: '${cleanKeywords[0] || 'A'}'})-[*..4]-(b {id: '${cleanKeywords[1] || 'B'}'})) RETURN p LIMIT 5
   - 寻找单个公司向外的风险传导担保网或控制链（1-2层）：
     MATCH p=(a {id: '${cleanKeywords[0] || 'A'}'})-[*..2]-() RETURN p LIMIT 20
   - 寻找是否存在资金/担保环路（互保链）：
     MATCH p=(n {id: '${cleanKeywords[0] || 'A'}'})-[*..3]->(n) RETURN p LIMIT 5
5. 如果问题与关联网络、路径、穿透、控股、担保无关，请直接输出 "NONE"。

用户当前的提问：${query}`

  try {
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: '请生成对应的 Cypher 语句：' }
    ]
    
    // Low temperature to ensure deterministic and accurate Cypher query
    const translateSettings = {
      ...settings,
      temperature: 0.0,
      maxTokens: 500
    }

    const res = await callLLM(translateSettings, messages)
    const rawResult = (typeof res === 'string' ? res : (res.content || '')).trim()
    
    // Clean up code blocks if LLM still added them
    let cleanQuery = rawResult.replace(/```(cypher|json|sql|javascript)?/gi, '').replace(/```/g, '').trim()
    
    // Remote any trailing semicolons or markdown quirks
    cleanQuery = cleanQuery.replace(/;+$/, '').trim()
    
    if (cleanQuery.toUpperCase() === 'NONE' || !cleanQuery.toUpperCase().includes('MATCH')) {
      return ""
    }
    
    return cleanQuery
  } catch (e) {
    console.warn('[cypherTranslator] Failed to translate user query to Cypher:', e.message)
    return ""
  }
}
