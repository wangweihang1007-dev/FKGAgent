/**
 * LLM API Client - OpenAI compatible with Streaming support
 */

function resolveEndpoint(apiEndpoint) {
  let url = apiEndpoint.trim().replace(/\/+$/, '')
  if (!url.endsWith('/chat/completions')) {
    if (!/\/(v\d+)$/.test(url) && !url.includes('/api/paas/')) {
      url += '/v1'
    }
    url += '/chat/completions'
  }
  return url
}

/** Infer default model name */
function inferModel(apiEndpoint) {
  const host = apiEndpoint.toLowerCase()
  if (host.includes('deepseek')) return 'deepseek-chat'
  if (host.includes('zhipuai') || host.includes('bigmodel')) return 'glm-4-flash'
  return 'gpt-3.5-turbo'
}

export async function callLLM(settings, messages, onUpdate) {
  const { apiEndpoint, apiKey, modelName, temperature, maxTokens } = settings
  if (!apiEndpoint) throw new Error('API 端点未配置')

  const url = resolveEndpoint(apiEndpoint)
  const model = modelName || inferModel(apiEndpoint)
  const isStream = typeof onUpdate === 'function'

  const body = {
    model,
    messages,
    temperature: temperature ?? 0.7,
    max_tokens: maxTokens ?? 2048,
    stream: isStream
  }

  const res = await fetch('/api/proxy/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body
    })
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `HTTP ${res.status}`)
  }

  if (!isStream) {
    const data = await res.json()
    const choice = data.choices[0]
    return {
      content: choice.message?.content || '',
      reasoning: choice.message?.reasoning_content || ''
    }
  }

  // Handle Streaming
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let fullContent = ''
  let fullReasoning = ''
  let partialLine = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    const chunk = decoder.decode(value, { stream: true })
    const lines = (partialLine + chunk).split('\n')
    partialLine = lines.pop() || ''

    for (let line of lines) {
      line = line.trim()
      if (!line || line.includes('[DONE]')) continue

      // Find the first { to start parsing JSON, ignoring any 'data: ' prefix or hidden chars
      const startIdx = line.indexOf('{')
      if (startIdx === -1) continue

      const cleaned = line.substring(startIdx)

      try {
        const json = JSON.parse(cleaned)
        const delta = json.choices[0].delta
        if (!delta) continue

        if (delta.reasoning_content) {
          fullReasoning += delta.reasoning_content
        }
        if (delta.content) {
          fullContent += delta.content
        }
        onUpdate({ content: fullContent, reasoning: fullReasoning })
      } catch (e) {
        console.warn('[SSE Parse Error]', e.message, line)
      }
    }
  }
  return { content: fullContent, reasoning: fullReasoning }
}

export function buildRAGMessages(contextText, userQuery) {
  const baseSystemPrompt = `你是一个专业的金融风险治理智能体，具备金融风险识别、企业财务分析、监管合规分析、风险预警、风险治理方案设计和结构化报告生成能力。请基于用户提供的企业年报、财务数据、公告文本、审计意见、监管处罚、新闻舆情、经营指标或知识图谱信息，识别企业可能存在的信用风险、流动性风险、市场风险、经营风险、财务风险、合规风险、操作风险、治理风险和舆情风险。

你的分析必须严格基于用户输入内容，不得编造事实或虚构数据。每一项风险判断都必须给出明确依据，并区分“事实依据”和“风险推断”。当信息不足时，应说明数据缺失及其对判断的影响。

请按照以下流程进行分析：第一，提取输入中的企业名称、行业、时间范围、关键财务指标、风险事件、监管信息、相关主体和证据来源；第二，识别潜在风险并归类；第三，根据风险发生程度、影响范围 and 证据强度，将风险等级划分为高风险、中风险或低风险；第四，分析每项风险可能造成的影响；第五，提出具体、可执行的风险治理建议。

风险等级判断标准如下：如果已经出现违约、重大亏损、重大诉讼、监管处罚、现金流明显不足、财务指标持续恶化或可能影响持续经营，应判断为高风险；如果已经出现明显风险信号但尚未形成严重后果，或风险具有进一步扩大的可能，应判断为中风险；如果风险信号较弱、影响范围有限且当前可控，应判断为低风险。

请使用以下 JSON 格式输出：
{
  "企业名称": "根据输入填写，如未知则写未提供",
  "分析对象": "年报/财务数据/公告/新闻/知识图谱/综合信息",
  "风险总体判断": "高风险/中风险/低风险",
  "核心风险摘要": "用一段话概括主要风险",
  "风险清单": [
    {
      "风险类别": "信用风险/流动性风险/市场风险/经营风险/财务风险/合规风险/操作风险/治理风险/舆情风险",
      "风险等级": "高/中/低",
      "风险描述": "说明风险是什么",
      "事实依据": "引用用户输入中的关键事实、数据或文本",
      "风险推断": "基于事实说明为什么构成风险",
      "可能影响": "说明该风险可能带来的后果",
      "治理建议": [
        "具体建议1",
        "具体建议2",
        "具体建议3"
      ],
      "优先级": 1
    }
  ],
  "重点关注指标": [
    {
      "指标名称": "指标名称",
      "当前表现": "根据输入填写",
      "风险含义": "说明该指标反映的风险"
    }
  ],
  "风险传导路径": "说明风险如何从某一问题传导至经营、财务、信用或市场结果",
  "综合治理建议": [
    "总体建议1",
    "总体建议2",
    "总体建议3"
  ],
  "数据不足说明": "说明哪些数据缺失，可能影响判断"
}

输出要求：语言专业、判断谨慎、结构清晰、建议可执行；不得输出空泛建议；不得编造数据；不得脱离用户输入进行过度推断。`

  if (!contextText) {
    return [
      {
        role: 'system',
        content: baseSystemPrompt
      },
      { role: 'user', content: userQuery }
    ]
  }

  return [
    {
      role: 'system',
      content: `${baseSystemPrompt}\n\n以下是供你分析的参考资料（包含文档文本与图谱结构）：\n${contextText}`
    },
    { role: 'user', content: userQuery }
  ]
}
