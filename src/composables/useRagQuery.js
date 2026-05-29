import { ref } from 'vue'
import { useGraphStore } from '@/stores/graphStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { useRagStore } from '@/stores/ragStore'
import { retrieveContext } from '@/services/ragRetriever'
import { runAgentLoop } from '@/services/agentEngine'

export function useRagQuery() {
  const graphStore = useGraphStore()
  const settings = useSettingsStore()
  const ragStore = useRagStore()

  async function askQuestion(query) {
    if (!query.trim()) return

    ragStore.addMessage('user', query)
    ragStore.setLoading(true)

    try {
      // Retrieve context from knowledge graph + imported files (for D3 highlighting)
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
        thinkingSteps: [],
        jsonReport: null,
        checkedAdvice: null,
        context: context || null, // UI will hide button if context is null
        timestamp: Date.now()
      }
      ragStore.messages.push(placeholderMsg)

      // 2. Call the ReAct autonomous Agent loop
      await runAgentLoop(query, settings, graphStore, (update) => {
        ragStore.updateMessage(assistantMsgId, update)
      })

      // 3. Persist the final assistant message with all thinkingSteps/report data to database!
      await ragStore.persistMessage(assistantMsgId)
    } catch (e) {
      ragStore.addMessage('assistant', `查询失败: ${e.message}`)
    } finally {
      ragStore.setLoading(false)
    }
  }

  return { askQuestion }
}
