import { callLLM } from './llmApiService'
import { searchFiles } from './apiClient'
import { retrieveContext, formatCombinedContext } from './ragRetriever'
import { extractKeywords } from '@/utils/textTokenizer'
import { findSeedNodes } from './graphService'
import { translateToCypher } from './cypherTranslator'

/**
 * ReAct Autonomous Wind Control Agent Engine - Simplified for direct, premium RAG generation.
 */

/**
 * Helper to classify user queries into financial vs non-financial intents.
 */
async function classifyIntent(userQuery, settings) {
  const systemPrompt = `你是一个高级智能路由系统。请分析用户输入的文本，判断它是否与“金融、财务、企业、商业、风险、理财、证券、审计、公司关系、股权、担保、投资、风控、资产、债务、年报、经营指标”等金融财务或企业商业话题强相关。
请严格返回以下标准 JSON 格式，不要包含任何 markdown 代码块包裹，也不要有任何其他解释性文字：
{"isFinancial": true, "reason": "简短分析原因"}
或
{"isFinancial": false, "reason": "简短分析原因"}`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userQuery.trim() }
  ]

  try {
    const res = await callLLM({
      ...settings,
      temperature: 0.0,
      maxTokens: 150
    }, messages)

    const raw = (typeof res === 'string' ? res : (res.content || '')).trim()
    const clean = raw.replace(/```(json)?/gi, '').replace(/```/g, '').trim()
    const data = JSON.parse(clean)
    return {
      isFinancial: !!data.isFinancial,
      reason: data.reason || "智能语义特征匹配"
    }
  } catch (err) {
    console.warn("[Intent Classifier] LLM classification failed, falling back to keyword heuristics:", err.message)
    const financeKeywords = ['金融', '财务', '风险', '公司', '企业', '年报', '债务', '资产', '负债', '担保', '股权', '投资', '持股', '股票', '资金', '借贷', '毛利', '审计', '风控', '理财', '证券', '利润', '营收', '赚钱', '财报'];
    const isFinancial = financeKeywords.some(word => userQuery.includes(word));
    return {
      isFinancial,
      reason: "启发式金融高频关键词匹配（本地安全兜底）"
    }
  }
}

/**
 * Execute a high-performance direct RAG summary generation.
 * @param {string} userQuery      Natural language question from user
 * @param {object} settings       Settings store (endpoint, api key, etc.)
 * @param {object} graphStore     Pinia graph store containing currentGraphId
 * @param {function} onUpdate     Callback for streaming thinking process to UI
 */
export async function runAgentLoop(userQuery, settings, graphStore, onUpdate) {
  const thinkingSteps = []

  const publishUpdate = (content = "", reasoning = "") => {
    onUpdate({
      content,
      thinkingSteps: [...thinkingSteps],
      reasoning
    })
  }

  // 1. Intent Classification Agent
  thinkingSteps.push({
    turn: 1,
    thought: "对用户输入进行全局意图语义分析，研判是否为金融财务、企业审计或风控强相关话题，以决定是否激活 GraphRAG 风控决策引擎。",
    action: `intent_classifier_agent(query="${userQuery}")`,
    observation: "正在评估提问类型与领域路由分类..."
  })
  publishUpdate()

  // Brief delay for nice UI flow
  await new Promise(r => setTimeout(r, 600))

  const classification = await classifyIntent(userQuery, settings)
  
  if (classification.isFinancial) {
    thinkingSteps[0].observation = `【判定：金融风控相关 ✅】原因: ${classification.reason}。系统将自动激活 GraphRAG 企业风险治理决策引擎！`
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    // 2. Keyword Extraction
    thinkingSteps.push({
      turn: 2,
      thought: "进行语义分词和实体识别，提取核心金融实体与风险分析维度关键词。",
      action: `extract_keywords_and_entities(query="${userQuery}")`,
      observation: "正在提取关键词..."
    })
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    const keywords = extractKeywords(userQuery)
    thinkingSteps[1].observation = keywords.length > 0
      ? `成功识别并提取风控关键词: ${JSON.stringify(keywords)}`
      : "未提取到明确保险/企业实体，已转入模糊语义多维召回。"
    publishUpdate()

    // 3. Cypher Generation
    thinkingSteps.push({
      turn: 3,
      thought: "评估是否涉及企业间关联路径、互保网络或股权控制链，尝试构建穿透式 Cypher 图查询语句。",
      action: `cypher_query_generator(query="${userQuery}", keywords=${JSON.stringify(keywords)})`,
      observation: "正在构建Cypher语句..."
    })
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    let cypherQuery = ""
    try {
      cypherQuery = await translateToCypher(userQuery, keywords, settings)
      thinkingSteps[2].observation = cypherQuery
        ? `已成功生成关系穿透 Cypher 语句:\n${cypherQuery}`
        : "此提问偏向于文档事实描述，无需生成 Cypher，后续将通过 BFS 结构关联检索。"
    } catch (e) {
      thinkingSteps[2].observation = `Cypher生成跳过: ${e.message}`
    }
    publishUpdate()

    // 4. Document Retrieval
    thinkingSteps.push({
      turn: 4,
      thought: "在本地上传的非结构化文档、年度财报等知识库中，执行倒排索引、关键词比对与语义召回。",
      action: `document_search(graphId="${graphStore.currentGraphId || ''}", keywords=${JSON.stringify(keywords)})`,
      observation: "正在匹配高相关财报段落事实..."
    })
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    let fileResults = []
    let globalKnowledge = ""
    const graphId = graphStore.currentGraphId
    if (graphId) {
      try {
        const response = await searchFiles(graphId, keywords, cypherQuery, userQuery)
        if (response && response.results) {
          fileResults = response.results
          globalKnowledge = response.globalKnowledge || ""
        } else {
          fileResults = response || []
        }

        const fileCount = fileResults.length
        const snippetCount = fileResults.reduce((acc, f) => acc + (f.snippets?.length || (f.fullContent ? 1 : 0)), 0)

        thinkingSteps[3].observation = fileCount > 0
          ? `数据召回成功！在 ${fileCount} 个文档中定位到 ${snippetCount} 处重要财务/合规背景段落。`
          : "未在已上传文档中匹配到高度相关的背景资料。"
      } catch (e) {
        thinkingSteps[3].observation = `文档库检索失败: ${e.message}`
      }
    } else {
      thinkingSteps[3].observation = "未关联知识图谱项目，跳过本地财报文档检索。"
    }
    publishUpdate()

    // 5. Subgraph BFS Expansion
    thinkingSteps.push({
      turn: 5,
      thought: "以实体种子节点为核心，在关系数据库中向外进行多层拓扑 BFS 扩展，提取关联担保人、关联持股比例等关系边。",
      action: `bfs_subgraph_explorer(seeds=${JSON.stringify(keywords)}, depth=${settings.bfsDepth || 2})`,
      observation: "正在图谱中扩展示意关系网络..."
    })
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    const seedIds = findSeedNodes(graphStore, keywords)
    let subgraph = { nodes: [], edges: [] }
    if (seedIds.length > 0) {
      subgraph = graphStore.bfsSubgraph(
        seedIds,
        settings.bfsDepth,
        settings.bfsMaxNodes
      )
    }

    thinkingSteps[4].observation = subgraph.nodes.length > 0
      ? `图谱拓扑匹配完毕！提取到 ${subgraph.nodes.length} 个实体节点及 ${subgraph.edges.length} 条关联网络边。`
      : "当前图数据库中未包含此关键词的实体关系节点。"
    publishUpdate()
    await new Promise(r => setTimeout(r, 400))

    // 6. Synthesize context & Call LLM
    thinkingSteps.push({
      turn: 6,
      thought: "将所有召回的文档段落与图谱结构事实输入大语言模型，请求最终的金融风控穿透研判简报生成。",
      action: `llm_reasoning_and_synthesis_generation()`,
      observation: "正在整理大屏指标并流式生成风控简报..."
    })
    publishUpdate()

    const contextText = formatCombinedContext(fileResults, subgraph, globalKnowledge)
    const context = {
      text: contextText,
      keywords,
      seedIds,
      subgraph,
      fileSnippets: fileResults,
      nodeIds: subgraph.nodes.map(n => n.id),
      globalKnowledge
    }

    const systemPrompt = `你是一个专业的金融风险治理助手。请根据以下从本地年报、文档以及图谱中检索到的风控背景上下文，直接回答用户关于企业财务或风险的提问。
请给出客观、条理清晰且精炼的汇总解答。如果上下文里没有相关信息，请积极根据你自身的金融风险治理背景知识库和常识进行专业解答。
请直接输出最终的分析回答，严禁输出任何 "Thought:"、"Action:" 或 JSON 格式。段落之间要有清晰的分段。

【风控检索背景上下文】:
${contextText || "未检索到相关的本地年报、文档或图谱关系数据。"}

请开始直接回答！`

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userQuery.trim() }
    ]

    try {
      const res = await callLLM(settings, messages, (streamUpdate) => {
        onUpdate({
          content: streamUpdate.content,
          thinkingSteps: [...thinkingSteps],
          reasoning: streamUpdate.reasoning || ""
        })
      })

      const finalAnswer = res.content || "生成回答为空。"
      thinkingSteps[5].observation = "智能金融研判简报及指标已全部生成完毕！"

      onUpdate({
        content: finalAnswer,
        thinkingSteps: [...thinkingSteps],
        reasoning: res.reasoning || "",
        context
      })
      return finalAnswer
    } catch (err) {
      const errMsg = `生成回答发生错误: ${err.message}`
      thinkingSteps[5].observation = `报告生成失败: ${err.message}`
      onUpdate({
        content: errMsg,
        thinkingSteps: [...thinkingSteps],
        reasoning: ""
      })
      return errMsg
    }

  } else {
    // ── NORMAL CHAT MODE ─────────────────────────────────────────
    thinkingSteps[0].observation = `【判定：通用闲聊 / 非金融话题 💬】原因: ${classification.reason}。系统已转入常规对话陪伴模式，开启温馨应答！`
    publishUpdate()
    await new Promise(r => setTimeout(r, 600))

    thinkingSteps.push({
      turn: 2,
      thought: "已跳过所有复杂的文档与图谱 GraphRAG 检索动作，以高情商、高可读性的普通聊天助手身份为用户解答。",
      action: `normal_chat_generator()`,
      observation: "正在生成回复中..."
    })
    publishUpdate()

    const systemPrompt = `你是一个友好、聪明、幽默且实用的AI助手。请以直接、亲切且清晰的方式回答用户的提问，提供高质量的解答。
段落之间要有清晰的分段，严禁输出任何 "Thought:"、"Action:"、"Observation:" 或 JSON 格式。请用自然的普通话对话。`

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userQuery.trim() }
    ]

    try {
      const res = await callLLM(settings, messages, (streamUpdate) => {
        onUpdate({
          content: streamUpdate.content,
          thinkingSteps: [...thinkingSteps],
          reasoning: streamUpdate.reasoning || ""
        })
      })

      const finalAnswer = res.content || "回复为空。"
      thinkingSteps[1].observation = "回复生成完成！"

      onUpdate({
        content: finalAnswer,
        thinkingSteps: [...thinkingSteps],
        reasoning: res.reasoning || ""
      })
      return finalAnswer
    } catch (err) {
      const errMsg = `常规对话发生错误: ${err.message}`
      thinkingSteps[1].observation = `生成失败: ${err.message}`
      onUpdate({
        content: errMsg,
        thinkingSteps: [...thinkingSteps],
        reasoning: ""
      })
      return errMsg
    }
  }
}

/**
 * Format structured JSON risk control report into a gorgeous, highly readable human-friendly Markdown layout.
 * Kept for reverse compatibility or other callers.
 */
export function formatJsonReportToMarkdown(jsonStr) {
  try {
    const data = tryRepairJson(jsonStr)
    if (!data) return jsonStr

    const md = []
    
    md.push(`# 📊 金融风险治理研判简报: ${data['企业名称'] || '未提供'}`)
    md.push(`**分析对象**: ${data['分析对象'] || '综合信息'} | **数据完善度**: ${data['数据不足说明'] && data['数据不足说明'] !== '无' ? '⚠️ 部分依赖推断' : '✅ 数据充分'}`)
    md.push('')

    const judgment = data['风险总体判断'] || '低风险'
    const summary = data['核心风险摘要'] || ''
    if (judgment.includes('高')) {
      md.push(`> [!CAUTION]`)
      md.push(`> **【风控总体判定：高风险等级 🚨】**`)
      md.push(`> ${summary}`)
    } else if (judgment.includes('中')) {
      md.push(`> [!WARNING]`)
      md.push(`> **【风控总体判定：中风险等级 ⚠️】**`)
      md.push(`> ${summary}`)
    } else {
      md.push(`> [!NOTE]`)
      md.push(`> **【风控总体判定：低风险等级 ✅】**`)
      md.push(`> ${summary}`)
    }
    md.push('')

    if (Array.isArray(data['重点关注指标']) && data['重点关注指标'].length > 0) {
      md.push(`### 📈 关键风控财务指标`)
      md.push(`| 指标名称 | 当前表现 | 风险含义与研判 |`)
      md.push(`| :--- | :--- | :--- |`)
      data['重点关注指标'].forEach(item => {
        md.push(`| **${item['指标名称']}** | \`${item['当前表现']}\` | ${item['风险含义']} |`)
      })
      md.push('')
    }

    if (data['风险传导路径']) {
      md.push(`### 🔄 风险传导路径剖析`)
      const steps = data['风险传导路径'].split('->').map(s => s.trim())
      if (steps.length > 1) {
        md.push(`> ` + steps.map(s => `\`${s}\``).join(' ➔ '))
      } else {
        md.push(`> ${data['风险传导路径']}`)
      }
      md.push('')
    }

    if (Array.isArray(data['风险清单']) && data['风险清单'].length > 0) {
      md.push(`### 🚨 深度穿透风险清单`)
      data['风险清单'].forEach((risk, i) => {
        const lv = risk['风险等级'] || '低'
        const badge = lv.includes('高') ? '🔴 高风险' : (lv.includes('中') ? '🟡 中风险' : '🟢 低风险')
        
        md.push(`#### ${i + 1}. [${risk['风险类别'] || '常规风险'}] ${risk['风险描述'] || ''} (${badge})`)
        md.push(`- **事实依据**: ${risk['事实依据'] || '无直接数字记录'}`)
        md.push(`- **风险推断**: *${risk['风险推断'] || ''}*`)
        md.push(`- **可能影响**: ${risk['可能影响'] || ''}`)
        if (Array.isArray(risk['治理建议']) && risk['治理建议'].length > 0) {
          md.push(`- **专项建议**:`)
          risk['治理建议'].forEach(adv => md.push(`  - 🛡️ ${adv}`))
        }
        md.push('')
      })
    }

    if (Array.isArray(data['综合治理建议']) && data['综合治理建议'].length > 0) {
      md.push(`### 🛡️ 智能综合治理方案`)
      data['综合治理建议'].forEach(item => {
        md.push(`- [ ] **${item}**`)
      })
      md.push('')
    }

    if (data['数据不足说明'] && data['数据不足说明'] !== '无' && data['数据不足说明'] !== '未提供' && data['数据不足说明'] !== '无数据') {
      md.push(`> [!NOTE]`)
      md.push(`> **尽调数据局限说明**: ${data['数据不足说明']}`)
    }

    return md.join('\n')
  } catch (e) {
    return jsonStr
  }
}

/**
 * Try to parse JSON directly. If it fails due to truncation, attempt to automatically
 * repair it by balancing braces/brackets, stripping trailing commas, and closing strings.
 */
export function tryRepairJson(jsonStr) {
  if (!jsonStr) return null;
  const startIdx = jsonStr.indexOf('{');
  if (startIdx === -1) return null;
  
  let cleanJson = jsonStr.slice(startIdx).trim();

  try {
    return JSON.parse(cleanJson);
  } catch (e) {
    // try to repair
  }

  let inString = false;
  let escape = false;
  const stack = [];
  let repaired = "";

  for (let i = 0; i < cleanJson.length; i++) {
    const char = cleanJson[i];
    if (escape) {
      repaired += char;
      escape = false;
      continue;
    }
    if (char === '\\') {
      repaired += char;
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      repaired += char;
      continue;
    }
    if (inString) {
      repaired += char;
      continue;
    }
    if (char === '{' || char === '[') {
      stack.push(char);
    } else if (char === '}') {
      if (stack[stack.length - 1] === '{') {
        stack.pop();
      }
    } else if (char === ']') {
      if (stack[stack.length - 1] === '[') {
        stack.pop();
      }
    }
    repaired += char;
  }

  if (inString) {
    repaired += '"';
  }

  repaired = repaired.trim();
  while (repaired.endsWith(':') || repaired.endsWith(',') || repaired.endsWith('[') || repaired.endsWith('{')) {
    const endedWith = repaired[repaired.length - 1];
    if (endedWith === '[' || endedWith === '{') {
      stack.pop();
    }
    repaired = repaired.slice(0, -1).trim();
  }

  while (stack.length > 0) {
    const openChar = stack.pop();
    repaired = repaired.trim();
    if (repaired.endsWith(',')) {
      repaired = repaired.slice(0, -1).trim();
    }
    if (openChar === '{') {
      repaired += '}';
    } else if (openChar === '[') {
      repaired += ']';
    }
  }

  repaired = repaired.replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(repaired);
  } catch (err) {
    console.warn("[Agent JSON Repair] Failed to parse repaired JSON:", err.message);
    return null;
  }
}
