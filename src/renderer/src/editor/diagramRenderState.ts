export type DiagramRenderState = {
  renderedKey: string | null
  transientFailedKey: string | null
  inFlightKey: string | null
}

export type DiagramRenderOutcome = 'success' | 'syntax' | 'runtime'

export function createDiagramRenderState(): DiagramRenderState {
  return { renderedKey: null, transientFailedKey: null, inFlightKey: null }
}

export function shouldScheduleDiagram(state: DiagramRenderState, key: string): boolean {
  return key !== state.renderedKey && key !== state.transientFailedKey && key !== state.inFlightKey
}

export function beginDiagramRender(state: DiagramRenderState, key: string): void {
  // 新渲染开始时旧键立即失效，避免渲染期间源码回退到旧键被误判为已渲染。
  state.renderedKey = null
  state.transientFailedKey = null
  state.inFlightKey = key
}

export function finishDiagramRender(
  state: DiagramRenderState,
  key: string,
  outcome: DiagramRenderOutcome,
): void {
  state.inFlightKey = null
  if (outcome === 'runtime') {
    state.renderedKey = null
    state.transientFailedKey = key
  } else {
    state.renderedKey = key
    state.transientFailedKey = null
  }
}

export function clearDiagramRender(state: DiagramRenderState): void {
  state.renderedKey = null
  state.transientFailedKey = null
  state.inFlightKey = null
}

export function handleDiagramFocusChange(state: DiagramRenderState): void {
  state.transientFailedKey = null
}
