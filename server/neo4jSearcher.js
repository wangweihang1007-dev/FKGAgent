import neo4j from 'neo4j-driver';

/**
 * Neo4j Global Knowledge Searcher
 * Connects to the 'fkg' database to provide global context for RAG.
 */

const driver = neo4j.driver(
  "neo4j://127.0.0.1:7687", 
  neo4j.auth.basic("neo4j", "zhuifeng110741")
);

export async function getGlobalKnowledge(keywords) {
  if (!keywords || keywords.length === 0) return "";
  
  const session = driver.session({ database: 'fkg' });
  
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
