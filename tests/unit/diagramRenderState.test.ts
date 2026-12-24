import { expect, test } from 'vitest'
import {
  beginDiagramRender,
  clearDiagramRender,
  createDiagramRenderState,
  finishDiagramRender,
  handleDiagramFocusChange,
  shouldScheduleDiagram,
} from '../../src/renderer/src/editor/diagramRenderState'

const KEY = 'plantuml\u0000@startuml\nA -> B\n@enduml'
const NEXT_KEY = 'plantuml\u0000@startuml\nA -> C\n@enduml'

test('渲染中回退到已渲染的旧源码时，旧键必须失效并重新调度', () => {
  const state = createDiagramRenderState()
  beginDiagramRender(state, KEY)
  finishDiagramRender(state, KEY, 'success')
  expect(shouldScheduleDiagram(state, KEY)).toBe(false)

  beginDiagramRender(state, NEXT_KEY)
  expect(shouldScheduleDiagram(state, KEY)).toBe(true)
  expect(state).toEqual({ renderedKey: null, transientFailedKey: null, inFlightKey: NEXT_KEY })
})

test('语法错误作为已渲染键在聚焦切换后不重试，源码变化或回退时才重新调度', () => {
  const state = createDiagramRenderState()
  beginDiagramRender(state, KEY)
  finishDiagramRender(state, KEY, 'syntax')
  handleDiagramFocusChange(state)
  handleDiagramFocusChange(state)
  expect(shouldScheduleDiagram(state, KEY)).toBe(false)
  expect(shouldScheduleDiagram(state, NEXT_KEY)).toBe(true)

  beginDiagramRender(state, NEXT_KEY)
  expect(shouldScheduleDiagram(state, KEY)).toBe(true)
  finishDiagramRender(state, KEY, 'syntax')
  expect(shouldScheduleDiagram(state, KEY)).toBe(false)
})

test('运行时失败可经聚焦切换或源码变化重试，新调度清除临时失败键', () => {
  const state = createDiagramRenderState()
  beginDiagramRender(state, KEY)
  finishDiagramRender(state, KEY, 'runtime')
  expect(shouldScheduleDiagram(state, KEY)).toBe(false)
  handleDiagramFocusChange(state)
  expect(shouldScheduleDiagram(state, KEY)).toBe(true)

  beginDiagramRender(state, KEY)
  finishDiagramRender(state, KEY, 'runtime')
  expect(shouldScheduleDiagram(state, NEXT_KEY)).toBe(true)
  beginDiagramRender(state, NEXT_KEY)
  expect(shouldScheduleDiagram(state, KEY)).toBe(true)
  expect(shouldScheduleDiagram(state, NEXT_KEY)).toBe(false)
})

test('clearDiagramRender 清空所有渲染与失败键', () => {
  const state = createDiagramRenderState()
  beginDiagramRender(state, KEY)
  clearDiagramRender(state)
  expect(state).toEqual({ renderedKey: null, transientFailedKey: null, inFlightKey: null })
  expect(shouldScheduleDiagram(state, KEY)).toBe(true)
})
