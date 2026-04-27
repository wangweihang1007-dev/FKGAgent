<template>
  <div class="graph-view">
    <AppSidebar />
    
    <!-- Resizer Handle -->
    <div 
      class="resizer" 
      @mousedown="startResizing"
      :class="{ dragging: isResizing }"
    ></div>

    <div class="graph-main">
      <GraphCanvas />
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from 'vue'
import AppSidebar from '@/components/layout/AppSidebar.vue'
import GraphCanvas from '@/components/graph/GraphCanvas.vue'

const STORAGE_KEY = 'zstp-sidebar-width'
const sidebarWidth = ref(350)
const isResizing = ref(false)

// Watch and update global CSS variable
watch(sidebarWidth, (val) => {
  document.documentElement.style.setProperty('--sidebar-width', val + 'px')
}, { immediate: true })

// Init width from localStorage
onMounted(() => {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved) {
    sidebarWidth.value = parseInt(saved, 10)
  }
})

function startResizing(e) {
  isResizing.value = true
  document.addEventListener('mousemove', handleMouseMove)
  document.addEventListener('mouseup', stopResizing)
  // Prevent text selection while dragging
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function handleMouseMove(e) {
  if (!isResizing.value) return
  
  // Constrain width between 250px and 800px
  const newWidth = Math.max(250, Math.min(800, e.clientX))
  sidebarWidth.value = newWidth
}

function stopResizing() {
  isResizing.value = false
  document.removeEventListener('mousemove', handleMouseMove)
  document.removeEventListener('mouseup', stopResizing)
  
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  
  // Save preference
  localStorage.setItem(STORAGE_KEY, sidebarWidth.value.toString())
}

onUnmounted(() => {
  stopResizing()
})
</script>

<style scoped>
.graph-view {
  display: flex;
  flex: 1;
  overflow: hidden;
  position: relative;
}

/* The invisible but hoverable hit area for resizing */
.resizer {
  width: 4px;
  cursor: col-resize;
  background: transparent;
  transition: background 0.2s;
  z-index: 100;
  position: relative;
  margin-left: -2px; /* Center it on the border */
}

.resizer:hover, .resizer.dragging {
  background: var(--color-primary-light);
  width: 4px;
}

.graph-main {
  flex: 1;
  overflow: hidden;
}
</style>
