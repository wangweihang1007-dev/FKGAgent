import neo4j from 'neo4j-driver';

/**
 * Neo4j Global Knowledge Searcher
 * Connects to the '2025' database to provide global context for RAG.
 */

const driver = neo4j.driver(
  "neo4j://127.0.0.1:7687", 
  neo4j.auth.basic("neo4j", "hang110741")
);

export async function getGlobalKnowledge(keywords) {
  if (!keywords || keywords.length === 0) return "";
  
  const session = driver.session({ database: '2025' });
  
  try {
    const result = await session.executeRead(tx =>
      tx.run(`
        MATCH (n)-[r]-(m)
        WHERE any(kw IN $keywords WHERE n.id CONTAINS kw) 
           OR any(kw IN $keywords WHERE m.id CONTAINS kw)
        RETURN n.id as start, type(r) as rel, m.id as end
        LIMIT 30
      `, { keywords })
    );

    if (result.records.length === 0) return "";

    const triplets = result.records.map(rec => 
      `- ${rec.get('start')} --[${rec.get('rel')}]--> ${rec.get('end')}`
    ).join('\n');

    return `\n=== Neo4j 全局知识库引用 ===\n${triplets}\n`;
  } catch (error) {
    console.error('[Neo4j] Global search failed:', error.message);
    return "";
  } finally {
    await session.close();
  }
}

export async function executeCustomCypher(cypherQuery) {
  if (!cypherQuery || typeof cypherQuery !== 'string') return "";

  // 1. 安全过滤检查 (防止恶意 Cypher 写入)
  const forbiddenKeywords = ['create', 'delete', 'set', 'merge', 'remove', 'drop', 'call', 'detach'];
  const queryLower = cypherQuery.toLowerCase();
  const isUnsafe = forbiddenKeywords.some(kw => {
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    return regex.test(queryLower);
  });
  if (isUnsafe) {
    console.warn('[Neo4j-Safe] Unsafe Cypher query blocked:', cypherQuery);
    return "\n=== Neo4j 安全警告 ===\n检测到包含写操作的图查询请求，已被安全沙箱拦截。\n";
  }

  const session = driver.session({ database: '2025' });

  try {
    const result = await session.executeRead(tx => tx.run(cypherQuery));
    if (result.records.length === 0) return "\n=== Neo4j 全局穿透检索 ===\n未检索到匹配的穿透关联信息。\n";

    // 2. 动态格式化查询结果为人类可读文本
    const lines = [];
    result.records.forEach((record, index) => {
      const row = [];
      record.keys.forEach(key => {
        const val = record.get(key);
        if (val && typeof val === 'object') {
          // 如果返回的是 Path、Node 或 Relationship 对象，进行自适应解析
          if (Array.isArray(val.segments)) {
            // 这是 Path
            const pathStr = val.segments.map(seg => {
              const s = seg.start.properties.id || seg.start.properties.name || '';
              const r = seg.relationship.type;
              const e = seg.end.properties.id || seg.end.properties.name || '';
              return `${s} --[${r}]--> ${e}`;
            }).join(' -> ');
            row.push(`关系路径: [ ${pathStr} ]`);
          } else if (val.labels && Array.isArray(val.labels)) {
            // 这是 Node
            const id = val.properties.id || val.properties.name || '';
            const labels = val.labels.join(', ');
            row.push(`实体: ${id}(${labels})`);
          } else if (val.type && val.start && val.end) {
            // 这是 Relationship
            row.push(`关系类型: ${val.type}`);
          } else {
            row.push(JSON.stringify(val.properties || val));
          }
        } else {
          row.push(`${key}: ${val}`);
        }
      });
      lines.push(`- 条目 #${index + 1}: ${row.join(' | ')}`);
    });

    return `\n=== Neo4j 全局穿透检索 ===\n${lines.join('\n')}\n`;
  } catch (error) {
    console.error('[Neo4j] Custom Cypher execution failed:', error.message, 'Query:', cypherQuery);
    return `\n=== Neo4j 全局穿透检索 (查询执行失败) ===\n错误信息: ${error.message}\n`;
  } finally {
    await session.close();
  }
}

