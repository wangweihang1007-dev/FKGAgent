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
  if (!contextText) {
    return [
      {
        role: 'system',
        content: '你是智能助手。'
      },
      { role: 'user', content: userQuery }
    ]
  }

  return [
    {
      role: 'system',
      content: `你是智能助手。这里有一些提取到的参考资料：\n\n${contextText}\n\n请优先基于上述参考资料回答用户的问题。如果参考资料中没有关于用户问题的内容，请直接利用你自身的知识给出合理的解答，不要说“参考资料没提”。`
    },
    { role: 'user', content: userQuery }
  ]
}
