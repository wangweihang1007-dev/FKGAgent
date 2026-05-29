<template>
  <div class="chat-message" :class="msg.role">
    <div class="msg-bubble">
      
      <!-- 1. 智能体自主推理轨迹 (Thinking Steps / ReAct Trace) -->
      <div v-if="msg.thinkingSteps && msg.thinkingSteps.length > 0" class="agent-trace-box">
        <div class="trace-header" @click="showTrace = !showTrace">
          <div class="trace-title">
            <span class="pulse-dot"></span>
            <span>🤖 智能体自主思考轨迹 (第 {{ msg.thinkingSteps.length }} 步推理)</span>
          </div>
          <button class="trace-toggle-btn">{{ showTrace ? '收起 ✕' : '展开 ⚙️' }}</button>
        </div>
        
        <transition name="slide">
          <div v-if="showTrace" class="trace-body">
            <div v-for="(step, index) in msg.thinkingSteps" :key="index" class="trace-step">
              <div class="step-badge"># 轮次 {{ step.turn }}</div>
              <div class="step-item">
                <span class="step-label">💭 思考:</span>
                <span class="step-text">{{ step.thought }}</span>
              </div>
              <div class="step-item">
                <span class="step-label">🛠️ 动作 (调用工具):</span>
                <code class="step-code">{{ step.action }}</code>
              </div>
              <div class="step-item observation-item">
                <span class="step-label">📥 反馈 (Observation):</span>
                <div class="step-observation">{{ step.observation }}</div>
              </div>
            </div>
          </div>
        </transition>
      </div>

      <!-- 1.5. 深度思考过程 (Model's Deep Reasoning Process) -->
      <div v-if="msg.reasoning && msg.reasoning.trim()" class="reasoning-box">
        <div class="reasoning-header" @click="showReasoning = !showReasoning">
          <div class="reasoning-title">
            <span class="reasoning-icon">🧠</span>
            <span>深度思考过程</span>
          </div>
        </div>
        
        <transition name="slide">
          <div v-if="showReasoning" class="reasoning-body">{{ msg.reasoning }}</div>
        </transition>
      </div>

      <!-- 2. 核心研判内容：统一展示为格式精美的标准 Markdown 文章段落 -->
      <div class="msg-content markdown-body" v-html="parseMarkdown(msg.content)">
      </div>


      <!-- 上下文知识引用查看器 -->
      <ContextViewer v-if="msg.context" :context="msg.context" />
    </div>
    <div class="msg-time">{{ formatTime(msg.timestamp) }}</div>
  </div>
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import ContextViewer from './ContextViewer.vue'
import { useRagStore } from '@/stores/ragStore'

const props = defineProps({
  msg: { type: Object, required: true }
})

const ragStore = useRagStore()

// Control states for accordion UI
const showTrace = ref(true)
const showReasoning = ref(true)
const activeRisks = reactive({ 0: true }) // Default open the first risk item

// Checked states for checkboxes
const checkedStates = reactive({
  special: {}, // { riskIdx: [true, false, ...] }
  global: []   // [true, false, ...]
})

// Initialize and watch checkedAdvice data
watch(() => props.msg.checkedAdvice, (val) => {
  if (val) {
    checkedStates.special = val.special || {}
    checkedStates.global = val.global || []
  } else {
    // Populate with default false values
    checkedStates.special = {}
    if (props.msg.jsonReport && Array.isArray(props.msg.jsonReport['风险清单'])) {
      props.msg.jsonReport['风险清单'].forEach((risk, rIdx) => {
        if (Array.isArray(risk['治理建议'])) {
          checkedStates.special[rIdx] = new Array(risk['治理建议'].length).fill(false)
        }
      })
    }
    checkedStates.global = props.msg.jsonReport && Array.isArray(props.msg.jsonReport['综合治理建议'])
      ? new Array(props.msg.jsonReport['综合治理建议'].length).fill(false)
      : []
  }
}, { immediate: true })

// Auto-persist checked states to backend database
async function onCheckboxChange() {
  props.msg.checkedAdvice = {
    special: { ...checkedStates.special },
    global: [ ...checkedStates.global ]
  }
  await ragStore.persistMessage(props.msg.id)
}

// Generate highly detailed wind-control Markdown report and trigger local browser download
function exportAuditReport() {
  const data = props.msg.jsonReport
  if (!data) return

  const md = []
  
  md.push(`# 📊 金融风险治理穿透审计报告: ${data['企业名称'] || '未提供'}`)
  md.push(`**导出时间**: ${new Date().toLocaleString()} | **分析类型**: ${data['分析对象'] || '综合研判'} | **风险评定**: \`[ ${data['风险总体判断'] || '常规风险'} ]\``)
  md.push(`---`)
  md.push(``)
  
  md.push(`## 🚨 核心研判摘要`)
  md.push(`> ${data['核心风险摘要'] || '无'}`)
  md.push(``)

  if (props.msg.reasoning) {
    md.push(`## 🧠 深度思考与推理轨迹`)
    md.push(props.msg.reasoning.split('\n').map(line => `> ${line}`).join('\n'))
    md.push(``)
  }

  if (Array.isArray(data['重点关注指标']) && data['重点关注指标'].length > 0) {
    md.push(`## 📈 关键风控指标审计`)
    md.push(`| 指标名称 | 当前表现 | 风险含义与研判 |`)
    md.push(`| :--- | :--- | :--- |`)
    data['重点关注指标'].forEach(item => {
      md.push(`| **${item['指标名称']}** | \`${item['当前表现']}\` | ${item['风险含义']} |`)
    })
    md.push(``)
  }

  if (data['风险传导路径']) {
    md.push(`## 🔄 风险传导路径图谱`)
    md.push(`\`\`\`\n${data['风险传导路径']}\n\`\`\``)
    md.push(``)
  }

  if (Array.isArray(data['风险清单']) && data['风险清单'].length > 0) {
    md.push(`## 🚨 深度穿透风险项与整改进度`)
    data['风险清单'].forEach((risk, idx) => {
      const lv = risk['风险等级'] || '低'
      md.push(`### ${idx + 1}. [${risk['风险类别'] || '常规风险'}] ${risk['风险描述']} (等级: **${lv}**)`)
      md.push(`- **事实依据**: ${risk['事实依据'] || '无'}`)
      md.push(`- **风险推断**: *${risk['风险推断'] || '无'}*`)
      md.push(`- **可能影响**: ${risk['可能影响'] || '无'}`)
      
      if (Array.isArray(risk['治理建议']) && risk['治理建议'].length > 0) {
        md.push(`- **🛡️ 专项整改进度**:`)
        risk['治理建议'].forEach((adv, aIdx) => {
          const isChecked = checkedStates.special[idx] && checkedStates.special[idx][aIdx]
          const checkIcon = isChecked ? ' [x] 🟢 已整改完成 / 已落实：' : ' [ ] ⏳ 待防范落实：'
          md.push(`  -${checkIcon}${adv}`)
        })
      }
      md.push(``)
    })
  }

  if (Array.isArray(data['综合治理建议']) && data['综合治理建议'].length > 0) {
    md.push(`## 🛡️ 智能综合治理待办方案`)
    data['综合治理建议'].forEach((item, idx) => {
      const isChecked = checkedStates.global[idx]
      const checkIcon = isChecked ? ' - [x] 🟢 已落实：' : ' - [ ] ⏳ 待落实：'
      md.push(`${checkIcon}${item}`)
    })
    md.push(``)
  }

  if (data['数据不足说明'] && data['数据不足说明'] !== '无' && data['数据不足说明'] !== '无数据') {
    md.push(`## ⚠️ 数据局限说明`)
    md.push(`> ${data['数据不足说明']}`)
    md.push(``)
  }

  // Trigger download
  const mdText = md.join('\n')
  const blob = new Blob([mdText], { type: 'text/markdown;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', `金融风险研判报告-${data['企业名称'] || '未提供企业'}.md`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

/** Robust and premium client-side Markdown to HTML Parser */
function parseMarkdown(text) {
  if (!text) return ''
  
  const lines = text.split('\n')
  const result = []
  
  let inList = false
  let listType = null // 'ul' or 'ol'
  let inTable = false
  let tableHeaders = []
  let tableRows = []
  let alertType = null // 'note' | 'warning' | 'caution' etc.
  let alertLines = []
  let inBlockquote = false
  let blockquoteLines = []

  const closeList = () => {
    if (inList) {
      result.push(`</${listType}>`)
      inList = false
      listType = null
    }
  }

  const closeTable = () => {
    if (inTable) {
      result.push('<div class="table-responsive"><table class="markdown-table">')
      if (tableHeaders.length > 0) {
        result.push('<thead><tr>')
        tableHeaders.forEach(h => result.push(`<th>${h}</th>`))
        result.push('</tr></thead>')
      }
      if (tableRows.length > 0) {
        result.push('<tbody>')
        tableRows.forEach(row => {
          result.push('<tr>')
          row.forEach(cell => result.push(`<td>${cell}</td>`))
          result.push('</tr>')
        })
        result.push('</tbody>')
      }
      result.push('</table></div>')
      inTable = false
      tableHeaders = []
      tableRows = []
    }
  }

  const closeBlockquote = () => {
    if (inBlockquote) {
      const content = blockquoteLines.join('\n')
      if (alertType) {
        result.push(`<div class="markdown-alert alert-${alertType.toLowerCase()}"><div class="alert-title">${alertType}</div><div class="alert-content">${parseInlineMarkdown(content)}</div></div>`)
      } else {
        result.push(`<blockquote>${parseInlineMarkdown(content)}</blockquote>`)
      }
      inBlockquote = false
      blockquoteLines = []
      alertType = null
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()

    // 1. Handle Table Rows
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeList()
      closeBlockquote()
      inTable = true
      
      const cells = trimmed.split('|')
        .map(c => c.trim())
        .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1)
      
      // Separator checks
      const isSeparator = cells.every(c => /^:?-+:?$/.test(c))
      if (isSeparator) {
        continue
      }

      if (tableHeaders.length === 0) {
        tableHeaders = cells.map(c => parseInlineMarkdown(c))
      } else {
        tableRows.push(cells.map(c => parseInlineMarkdown(c)))
      }
      continue
    } else {
      closeTable()
    }

    // 2. Handle Blockquotes and GitHub Alerts
    if (line.startsWith('>') || line.startsWith(' >')) {
      closeList()
      inBlockquote = true
      
      const blockContent = line.replace(/^\s*>\s?/, '')
      const alertMatch = blockContent.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)
      if (alertMatch) {
        alertType = alertMatch[1].toUpperCase()
        continue
      }
      blockquoteLines.push(blockContent)
      continue
    } else {
      closeBlockquote()
    }

    // 3. Handle Headers
    if (trimmed.startsWith('#')) {
      closeList()
      const match = trimmed.match(/^(#{1,6})\s+(.+)$/)
      if (match) {
        const level = match[1].length
        const content = parseInlineMarkdown(match[2])
        result.push(`<h${level}>${content}</h${level}>`)
        continue
      }
    }

    // 4. Handle Horizontal Rules
    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      closeList()
      result.push('<hr class="markdown-hr" />')
      continue
    }

    // 5. Handle List Items
    const ulMatch = trimmed.match(/^([-*])\s+(.+)$/)
    const olMatch = trimmed.match(/^(\d+)\.\s+(.+)$/)
    
    if (ulMatch) {
      let content = ulMatch[2]
      if (listType !== 'ul') {
        closeList()
        inList = true
        listType = 'ul'
        result.push('<ul>')
      }
      
      const taskMatch = content.match(/^\[([ xX])\]\s+(.+)$/)
      if (taskMatch) {
        const checked = taskMatch[1] !== ' ' ? 'checked disabled' : 'disabled'
        const label = parseInlineMarkdown(taskMatch[2])
        result.push(`<li class="task-list-item"><input type="checkbox" ${checked} class="task-checkbox" /> <span class="task-text">${label}</span></li>`)
      } else {
        result.push(`<li>${parseInlineMarkdown(content)}</li>`)
      }
      continue
    } else if (olMatch) {
      const content = olMatch[2]
      if (listType !== 'ol') {
        closeList()
        inList = true
        listType = 'ol'
        result.push('<ol>')
      }
      result.push(`<li>${parseInlineMarkdown(content)}</li>`)
      continue
    } else {
      closeList()
    }

    // 6. Default Paragraph
    if (trimmed) {
      result.push(`<p>${parseInlineMarkdown(line)}</p>`)
    } else {
      result.push('<div class="markdown-spacing"></div>')
    }
  }

  closeList()
  closeTable()
  closeBlockquote()

  return result.join('\n')
}

function parseInlineMarkdown(text) {
  if (!text) return ''
  
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

  // Inline Code: `code`
  html = html.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')

  // Strong / Bold: **bold**
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>')

  // Emphasis / Italic: *italic*
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  html = html.replace(/_([^_]+)_/g, '<em>$1</em>')

  // Flow arrows
  html = html.replace(/➔|->/g, '<span class="flow-arrow">➔</span>')

  // Risk highlighting badges
  html = html.replace(/🚨\s*(?:高风险等级|高风险)/g, '<span class="risk-badge-text risk-high">🚨 高风险</span>')
  html = html.replace(/⚠️\s*(?:中风险等级|中风险)/g, '<span class="risk-badge-text risk-medium">⚠️ 中风险</span>')
  html = html.replace(/✅\s*(?:低风险等级|低风险)/g, '<span class="risk-badge-text risk-low">✅ 低风险</span>')

  return html
}

function toggleRisk(idx) {
  activeRisks[idx] = !activeRisks[idx]
}

function formatTime(ts) {
  const d = new Date(ts)
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}

/** Get class name for risk level (red/yellow/green color theme) */
function getRiskClass(level) {
  if (!level) return 'low'
  const lv = level.toLowerCase()
  if (lv.includes('高') || lv.includes('high')) return 'high'
  if (lv.includes('中') || lv.includes('med')) return 'medium'
  return 'low'
}

/** Parse propagation path from text to array */
function parsePropagation(pathStr) {
  if (!pathStr) return []
  return pathStr.split(/->|➔/).map(s => s.trim()).filter(Boolean)
}

/** Calculate progress bar percentage for Asset-Liability Ratio */
function getProgressWidth(valStr) {
  if (!valStr) return '0%'
  const val = parseFloat(valStr.replace(/%/g, ''))
  if (isNaN(val)) return '0%'
  return `${Math.min(100, val)}%`
}

/** Check if Debt Ratio is in high risk zone */
function getDebtRatioClass(valStr) {
  if (!valStr) return 'progress-safe'
  const val = parseFloat(valStr.replace(/%/g, ''))
  if (isNaN(val)) return 'progress-safe'
  return val > 70 ? 'progress-danger' : 'progress-safe'
}
</script>

<style scoped>
.chat-message {
  display: flex;
  flex-direction: column;
  margin-bottom: 16px;
  width: 100%;
}
.chat-message.user {
  align-items: flex-end;
}
.chat-message.assistant {
  align-items: flex-start;
}
.msg-bubble {
  max-width: 95%;
  width: 100%;
  padding: 12px 16px;
  border-radius: var(--radius-lg);
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
  box-sizing: border-box;
}
.user .msg-bubble {
  background: #ffffff;
  color: #1f2937;
  border-bottom-right-radius: var(--radius-sm);
  max-width: 80%;
  width: auto;
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: 0.3px;
  padding: 10px 16px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
  border: 1px solid var(--color-border);
}

@keyframes userBubbleShift {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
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

.msg-content {
  white-space: pre-wrap;
}

/* 📥 一键导出审计报告按钮 */
.audit-export-action {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
  margin-bottom: 8px;
  width: 100%;
}
.export-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  background: linear-gradient(135deg, #1e40af, #3b82f6, #60a5fa);
  background-size: 200% 200%;
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.25);
  padding: 10px 22px;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.5px;
  border-radius: 30px;
  cursor: pointer;
  box-shadow: 0 4px 15px rgba(59, 130, 246, 0.3), inset 0 2px 4px rgba(255, 255, 255, 0.25);
  transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  user-select: none;
  animation: gradientShift 6s ease infinite;
}
@keyframes gradientShift {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}
.export-btn:hover {
  transform: translateY(-3px) scale(1.02);
  box-shadow: 0 8px 25px rgba(59, 130, 246, 0.5), inset 0 2px 4px rgba(255, 255, 255, 0.4);
  border-color: rgba(255, 255, 255, 0.45);
}
.export-btn:active {
  transform: translateY(-1px) scale(0.98);
  box-shadow: 0 4px 10px rgba(59, 130, 246, 0.3);
}
.btn-icon {
  font-size: 15px;
  display: inline-block;
  animation: bounceDown 2s infinite;
}
@keyframes bounceDown {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(2px); }
}

/* 🧠 深度思考过程折叠盒 */
.reasoning-box {
  background: rgba(59, 130, 246, 0.02);
  border: 1px solid rgba(59, 130, 246, 0.1);
  border-radius: var(--radius-md);
  margin-bottom: 12px;
  overflow: hidden;
  box-sizing: border-box;
  width: 100%;
}
.reasoning-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: rgba(59, 130, 246, 0.05);
  cursor: pointer;
  user-select: none;
}
.reasoning-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: bold;
  color: var(--color-primary);
}
.reasoning-icon {
  font-size: 14px;
}
.reasoning-toggle-btn {
  background: none;
  border: none;
  font-size: 10px;
  color: var(--color-primary);
  cursor: pointer;
}
.reasoning-body {
  padding: 12px;
  border-top: 1px solid rgba(59, 130, 246, 0.1);
  background: var(--color-bg);
  font-size: 11.5px;
  color: var(--color-text-secondary);
  line-height: 1.6;
  white-space: pre-wrap;
}

/* 🤖 思考轨迹折叠盒 */
.agent-trace-box {
  background: rgba(0, 0, 0, 0.03);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  margin-bottom: 12px;
  overflow: hidden;
  box-sizing: border-box;
}
.trace-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.05);
  cursor: pointer;
  user-select: none;
}
.trace-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: bold;
  color: var(--color-text-secondary);
}
.pulse-dot {
  width: 6px;
  height: 6px;
  background: #3b82f6;
  border-radius: 50%;
  animation: pulse 1.5s infinite;
}
@keyframes pulse {
  0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.7); }
  70% { transform: scale(1); box-shadow: 0 0 0 6px rgba(59, 130, 246, 0); }
  100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(59, 130, 246, 0); }
}
.trace-toggle-btn {
  background: none;
  border: none;
  font-size: 10px;
  color: #3b82f6;
  cursor: pointer;
}
.trace-body {
  padding: 10px;
  border-top: 1px dashed var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--color-bg);
}
.trace-step {
  border-left: 2px solid #3b82f6;
  padding-left: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.step-badge {
  font-size: 10px;
  background: rgba(59, 130, 246, 0.15);
  color: #3b82f6;
  padding: 1px 6px;
  border-radius: 4px;
  width: fit-content;
  font-weight: bold;
}
.step-item {
  font-size: 11px;
}
.step-label {
  font-weight: bold;
  color: var(--color-text-muted);
  margin-right: 4px;
}
.step-text {
  color: var(--color-text-secondary);
}
.step-code {
  background: rgba(0, 0, 0, 0.05);
  color: #c7254e;
  padding: 1px 4px;
  border-radius: 3px;
  font-family: var(--font-mono, monospace);
  font-size: 10px;
  display: inline-block;
  word-break: break-all;
}
.observation-item {
  background: rgba(0, 0, 0, 0.02);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 6px;
}
.step-observation {
  font-size: 10px;
  font-family: var(--font-mono, monospace);
  color: var(--color-text-secondary);
  white-space: pre-wrap;
  margin-top: 2px;
  max-height: 120px;
  overflow-y: auto;
}

/* 🖼️ 金融风控大屏卡片 (Premium Wind-Control Dashboard) */
.wind-control-dashboard {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  box-sizing: border-box;
}

.dashboard-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 2px solid var(--color-border);
  padding-bottom: 10px;
}
.company-info {
  display: flex;
  align-items: center;
  gap: 10px;
}
.company-icon {
  font-size: 24px;
}
.company-name {
  margin: 0;
  font-size: 16px;
  font-weight: bold;
  color: var(--color-text);
}
.analysis-type {
  font-size: 11px;
  color: var(--color-text-muted);
}
.risk-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 20px;
  font-size: 11px;
  font-weight: bold;
  border: 1px solid;
}
.risk-badge.high {
  background: rgba(239, 68, 68, 0.1);
  color: #ef4444;
  border-color: rgba(239, 68, 68, 0.3);
}
.risk-badge.high .pulse-indicator {
  width: 6px;
  height: 6px;
  background: #ef4444;
  border-radius: 50%;
  box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.5);
  animation: pulse-red 1.2s infinite;
}
@keyframes pulse-red {
  0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); }
  70% { transform: scale(1); box-shadow: 0 0 0 5px rgba(239, 68, 68, 0); }
  100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
}
.risk-badge.medium {
  background: rgba(245, 158, 11, 0.1);
  color: #f59e0b;
  border-color: rgba(245, 158, 11, 0.3);
}
.risk-badge.medium .pulse-indicator {
  width: 6px;
  height: 6px;
  background: #f59e0b;
  border-radius: 50%;
  animation: pulse-yellow 1.2s infinite;
}
@keyframes pulse-yellow {
  0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.7); }
  70% { transform: scale(1); box-shadow: 0 0 0 5px rgba(245, 158, 11, 0); }
  100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
}
.risk-badge.low {
  background: rgba(16, 185, 129, 0.1);
  color: #10b981;
  border-color: rgba(16, 185, 129, 0.3);
}
.risk-badge.low .pulse-indicator {
  width: 6px;
  height: 6px;
  background: #10b981;
  border-radius: 50%;
  animation: pulse-green 1.2s infinite;
}
@keyframes pulse-green {
  0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
  70% { transform: scale(1); box-shadow: 0 0 0 5px rgba(16, 185, 129, 0); }
  100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
}

.dashboard-summary-card {
  background: rgba(0, 0, 0, 0.02);
  border-left: 4px solid var(--color-primary);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
}
.summary-title {
  font-weight: bold;
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.summary-content {
  margin: 0;
  font-size: 12.5px;
  color: var(--color-text-secondary);
}

.section-title {
  font-size: 13px;
  font-weight: bold;
  margin: 0 0 8px 0;
  color: var(--color-text);
  border-left: 3px solid var(--color-primary);
  padding-left: 8px;
}

/* 财务指标卡片 */
.metrics-section {
  display: flex;
  flex-direction: column;
}
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
}
.metric-card {
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
}
.metric-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.metric-name {
  font-size: 11px;
  color: var(--color-text-muted);
}
.metric-value {
  font-size: 12.5px;
  font-weight: bold;
  color: var(--color-primary);
}
.metric-meaning {
  font-size: 10px;
  color: var(--color-text-secondary);
  opacity: 0.8;
  margin-top: auto;
}

/* 进度条样式 */
.progress-bar-container {
  margin: 4px 0 6px 0;
}
.progress-track {
  height: 5px;
  background: rgba(0, 0, 0, 0.08);
  border-radius: 3px;
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  border-radius: 3px;
}
.progress-fill.progress-safe {
  background: #10b981;
}
.progress-fill.progress-danger {
  background: #ef4444;
}
.progress-labels {
  display: flex;
  justify-content: space-between;
  font-size: 8px;
  color: var(--color-text-muted);
  margin-top: 2px;
}

/* 风险传导路径可视化 */
.propagation-section {
  width: 100%;
}
.propagation-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 10px;
  box-sizing: border-box;
}
.flow-node-container {
  display: flex;
  align-items: center;
  gap: 6px;
}
.flow-node {
  background: rgba(59, 130, 246, 0.08);
  border: 1px solid rgba(59, 130, 246, 0.2);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.node-index {
  background: #3b82f6;
  color: #fff;
  border-radius: 50%;
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: bold;
}
.node-text {
  color: var(--color-text-secondary);
  font-weight: bold;
}
.flow-arrow {
  color: #3b82f6;
  font-weight: bold;
  font-size: 11px;
}

/* 深度穿透折叠清单 */
.risk-accordion {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.risk-accordion-item {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--color-bg);
}
.accordion-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  cursor: pointer;
  user-select: none;
  background: rgba(0, 0, 0, 0.01);
}
.accordion-header:hover {
  background: rgba(0, 0, 0, 0.03);
}
.accordion-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}
.risk-bullet {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.risk-bullet.high { background: #ef4444; }
.risk-bullet.medium { background: #f59e0b; }
.risk-bullet.low { background: #10b981; }

.risk-cat {
  font-weight: bold;
  color: var(--color-primary);
}
.risk-desc-title {
  color: var(--color-text);
  font-weight: 500;
}
.accordion-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}
.risk-level-badge {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: bold;
}
.risk-level-badge.high { background: rgba(239, 68, 68, 0.15); color: #ef4444; }
.risk-level-badge.medium { background: rgba(245, 158, 11, 0.15); color: #f59e0b; }
.risk-level-badge.low { background: rgba(16, 185, 129, 0.15); color: #10b981; }

.accordion-arrow {
  font-size: 9px;
  color: var(--color-text-muted);
}
.accordion-body {
  padding: 12px;
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.accordion-content-row {
  display: flex;
  gap: 8px;
  font-size: 11.5px;
}
.row-icon {
  font-size: 12px;
}
.row-text {
  color: var(--color-text-secondary);
}
.row-label {
  color: var(--color-text);
}
.inference-text {
  font-style: italic;
  opacity: 0.9;
}

/* 专项防范治理建议清单 */
.special-advice-box {
  background: rgba(0, 0, 0, 0.02);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  margin-top: 6px;
}
.advice-title {
  font-weight: bold;
  font-size: 11px;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}
.advice-checklist {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checklist-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}
.checklist-checkbox {
  margin-top: 3px;
  cursor: pointer;
}
.checklist-text {
  font-size: 11px;
  color: var(--color-text-secondary);
  line-height: 1.4;
}

/* 综合治理建议大面板 */
.global-advice-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 12px;
}
.global-advice-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
  border-bottom: 1px solid rgba(0, 0, 0, 0.02);
}
.global-advice-item:last-child {
  border-bottom: none;
}
.global-advice-checkbox {
  margin-top: 3px;
  cursor: pointer;
}
.global-advice-text {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

/* 页脚说明 */
.dashboard-footer {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  background: rgba(245, 158, 11, 0.05);
  border: 1px solid rgba(245, 158, 11, 0.15);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  font-size: 11px;
  color: #b45309;
}

/* 滑动动画 */
.slide-enter-active, .slide-leave-active {
  transition: all 0.25s ease-out;
  max-height: 400px;
}
.slide-enter-from, .slide-leave-to {
  max-height: 0;
  opacity: 0;
  overflow: hidden;
}

/* Premium styled elements for markdown-body inside ChatMessage */
.markdown-body {
  font-size: 13.5px;
  color: var(--color-text-secondary);
  line-height: 1.7;
}

.markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4 {
  color: var(--color-text);
  font-weight: 700;
  margin-top: 18px;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.markdown-body h1 {
  font-size: 18px;
  border-bottom: 2px solid var(--color-border);
  padding-bottom: 6px;
  background: linear-gradient(135deg, var(--color-primary), #60a5fa);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.markdown-body h2 {
  font-size: 16px;
  border-bottom: 1px solid var(--color-border);
  padding-bottom: 4px;
}

.markdown-body h3 {
  font-size: 14.5px;
}

.markdown-body p {
  margin: 8px 0;
}

.markdown-body ul, .markdown-body ol {
  padding-left: 20px;
  margin: 10px 0;
}

.markdown-body li {
  margin: 5px 0;
}

.markdown-spacing {
  height: 8px;
}

.inline-code {
  background: rgba(239, 68, 68, 0.08);
  color: #ef4444;
  font-family: var(--font-mono, monospace);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 11.5px;
  border: 1px solid rgba(239, 68, 68, 0.15);
}

/* Beautiful glassmorphic markdown tables */
.table-responsive {
  width: 100%;
  overflow-x: auto;
  margin: 14px 0;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}

.markdown-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 12.5px;
  background: rgba(255, 255, 255, 0.01);
}

.markdown-table th {
  background: rgba(0, 0, 0, 0.03);
  color: var(--color-text);
  font-weight: bold;
  padding: 8px 12px;
  border-bottom: 2px solid var(--color-border);
}

.markdown-table td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-secondary);
}

.markdown-table tr:last-child td {
  border-bottom: none;
}

.markdown-table tr:nth-child(even) {
  background: rgba(255, 255, 255, 0.02);
}

/* Elegant styled quotes and GitHub alerts */
blockquote {
  border-left: 4px solid var(--color-primary);
  background: rgba(59, 130, 246, 0.03);
  padding: 10px 14px;
  margin: 12px 0;
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  font-style: italic;
}

.markdown-alert {
  border-left: 4px solid;
  border-radius: var(--radius-sm);
  padding: 10px 14px;
  margin: 14px 0;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}

.alert-note {
  border-color: #3b82f6;
  background: rgba(59, 130, 246, 0.03);
}
.alert-note .alert-title {
  color: #3b82f6;
}

.alert-tip {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.03);
}
.alert-tip .alert-title {
  color: #10b981;
}

.alert-important {
  border-color: #8b5cf6;
  background: rgba(139, 92, 246, 0.03);
}
.alert-important .alert-title {
  color: #8b5cf6;
}

.alert-warning {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.03);
}
.alert-warning .alert-title {
  color: #f59e0b;
}

.alert-caution {
  border-color: #ef4444;
  background: rgba(239, 68, 68, 0.03);
}
.alert-caution .alert-title {
  color: #ef4444;
}

.alert-title {
  font-weight: bold;
  font-size: 11px;
  text-transform: uppercase;
  margin-bottom: 4px;
  letter-spacing: 0.5px;
}

.alert-content {
  font-size: 12.5px;
}

/* Styled checklists in markdown text body */
.task-list-item {
  list-style: none;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 6px 0;
}
.task-checkbox {
  margin-top: 4px;
  cursor: not-allowed;
}
.task-text {
  font-size: 13px;
}

.markdown-hr {
  border: 0;
  height: 1px;
  background: linear-gradient(90deg, rgba(59, 130, 246, 0.3), rgba(0,0,0,0));
  margin: 16px 0;
}

/* Premium styled Interactive Checklist Card and Area */
.wind-control-interactive-area {
  margin-top: 20px;
  border-top: 1px dashed var(--color-border);
  padding-top: 16px;
  width: 100%;
  box-sizing: border-box;
}

.interactive-checklist-card {
  background: rgba(255, 255, 255, 0.01);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(59, 130, 246, 0.12);
  border-radius: var(--radius-lg);
  padding: 16px;
  box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.12);
  margin-bottom: 16px;
  box-sizing: border-box;
  width: 100%;
}

.checklist-card-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  border-bottom: 1px solid rgba(59, 130, 246, 0.1);
  padding-bottom: 12px;
}

.checklist-icon {
  font-size: 20px;
  background: rgba(59, 130, 246, 0.1);
  padding: 6px;
  border-radius: 8px;
  border: 1px solid rgba(59, 130, 246, 0.15);
}

.checklist-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.checklist-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--color-text);
  letter-spacing: 0.5px;
}

.checklist-subtitle {
  font-size: 10.5px;
  color: var(--color-text-muted);
}

.checklist-group {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 14px;
}

.border-top-dash {
  border-top: 1px dashed rgba(59, 130, 246, 0.15);
  padding-top: 14px;
}

.group-title {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--color-primary);
  text-transform: uppercase;
  letter-spacing: 0.8px;
}

.risk-checklist-subgroup {
  background: rgba(0, 0, 0, 0.02);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  margin-bottom: 4px;
}

.subgroup-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
  border-left: 2.5px solid var(--color-primary);
  padding-left: 6px;
}

.advice-checklist, .global-advice-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.checklist-item, .global-advice-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  font-size: 11.5px;
  color: var(--color-text-secondary);
  line-height: 1.45;
  transition: color 0.2s ease;
}

.checklist-item:hover, .global-advice-item:hover {
  color: var(--color-text);
}

.checklist-checkbox, .global-advice-checkbox {
  margin-top: 2px;
  cursor: pointer;
  accent-color: var(--color-primary);
}

.checklist-text, .global-advice-text {
  font-size: 11.5px;
  color: var(--color-text-secondary);
}

/* Ultra-premium eye-catching styled bold/strong text */
.markdown-body strong {
  color: var(--color-text);
  background: linear-gradient(120deg, rgba(59, 130, 246, 0.16) 0%, rgba(59, 130, 246, 0.05) 100%);
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 700;
  border-bottom: 1.5px solid rgba(59, 130, 246, 0.35);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
  margin: 0 2px;
}

/* Beautiful glowing risk badges in markdown-body */
.risk-badge-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 800;
  padding: 2.5px 9px;
  border-radius: 20px;
  border: 1px solid;
  margin: 0 4px;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.06);
  vertical-align: middle;
  line-height: 1;
}

.risk-badge-text.risk-high {
  background: rgba(239, 68, 68, 0.14);
  color: #ef4444;
  border-color: rgba(239, 68, 68, 0.35);
  box-shadow: 0 2px 10px rgba(239, 68, 68, 0.15);
}

.risk-badge-text.risk-medium {
  background: rgba(245, 158, 11, 0.14);
  color: #f59e0b;
  border-color: rgba(245, 158, 11, 0.35);
  box-shadow: 0 2px 10px rgba(245, 158, 11, 0.15);
}

.risk-badge-text.risk-low {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
  border-color: rgba(16, 185, 129, 0.35);
  box-shadow: 0 2px 10px rgba(16, 185, 129, 0.15);
}
</style>
