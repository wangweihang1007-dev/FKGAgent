import { ref } from 'vue'
import { useGraphStore } from '@/stores/graphStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { useRagStore } from '@/stores/ragStore'
import { retrieveContext } from '@/services/ragRetriever'
import { callLLM, buildRAGMessages } from '@/services/llmApiService'

export function useRagQuery() {
  const graphStore = useGraphStore()
  const settings = useSettingsStore()
  const ragStore = useRagStore()

  async function askQuestion(query) {
    if (!query.trim()) return

    ragStore.addMessage('user', query)
    ragStore.setLoading(true)

    try {
      // Retrieve context from knowledge graph + imported files
      const context = await retrieveContext(graphStore, query, settings)
      ragStore.setLastContext(context)

      // Highlight related nodes if any
      if (context && context.nodeIds) {
        graphStore.setHighlightedNodes(context.nodeIds)
      }

      // 1. Create a placeholder message for the assistant
      const assistantMsgId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      const placeholderMsg = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        reasoning: '',
        context: context || null, // UI will hide button if context is null
        timestamp: Date.now()
      }
      ragStore.messages.push(placeholderMsg)

      // 2. Build messages and call LLM with streaming callback
      const contextText = context ? context.text : null
      const messages = buildRAGMessages(contextText, query)
      
      await callLLM(settings, messages, (update) => {
        ragStore.updateMessage(assistantMsgId, update)
      })
    } catch (e) {
      ragStore.addMessage('assistant', `查询失败: ${e.message}`)
    } finally {
      ragStore.setLoading(false)
    }
  }

  return { askQuestion }
}
