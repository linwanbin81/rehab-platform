export async function openHandLandmarker(signal: AbortSignal) {
  const response = await fetch('/models/hand_landmarker.task', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  })
  if (!response.ok) throw new Error(`手部模型加载失败（HTTP ${response.status}）`)
  const modelAssetBuffer = new Uint8Array(await response.arrayBuffer())
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/wasm')
  signal.throwIfAborted()
  const model = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
  })
  return { model, connections: HandLandmarker.HAND_CONNECTIONS }
}
