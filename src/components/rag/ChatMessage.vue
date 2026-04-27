<template>
  <div class="chat-message" :class="msg.role">
    <div class="msg-bubble">
      <div v-if="msg.reasoning" class="msg-reasoning">
        <div class="reasoning-header">
          <span class="reasoning-icon">🧠</span> 思维过程
        </div>
        <div class="reasoning-body">{{ msg.reasoning }}</div>
      </div>
      <div class="msg-content">{{ msg.content }}</div>
      <ContextViewer v-if="msg.context" :context="msg.context" />
    </div>
    <div class="msg-time">{{ formatTime(msg.timestamp) }}</div>
  </div>
</template>

<script setup>
import ContextViewer from './ContextViewer.vue'

defineProps({
  msg: { type: Object, required: true }
})

function formatTime(ts) {
  const d = new Date(ts)
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}
</script>

<style scoped>
.chat-message {
  display: flex;
  flex-direction: column;
  margin-bottom: 12px;
}
.chat-message.user {
  align-items: flex-end;
}
.chat-message.assistant {
  align-items: flex-start;
}
.msg-bubble {
  max-width: 90%;
  padding: 10px 14px;
  border-radius: var(--radius-lg);
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
}
.user .msg-bubble {
  background: var(--color-primary);
  color: #fff;
  border-bottom-right-radius: var(--radius-sm);
}
.assistant .msg-bubble {
  background: var(--color-bg-card);
  border: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-sm);
}
.msg-time {
  font-size: 10px;
  color: var(--color-text-muted);
  margin-top: 3px;
  padding: 0 4px;
}
.msg-reasoning {
  border-left: 2px solid var(--color-border);
  margin-bottom: 8px;
  padding-left: 10px;
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono, monospace);
}
.reasoning-header {
  font-size: 11px;
  font-weight: bold;
  color: var(--color-text-muted);
  margin-bottom: 4px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.reasoning-body {
  font-size: 12px;
  color: var(--color-text-secondary);
  opacity: 0.8;
  white-space: pre-wrap;
}
</style>
