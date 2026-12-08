import { useEffect, useRef, useState } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'
import { createScene } from './scene.ts'
import type { CameraCommand, SceneSettings } from './scene.ts'
import type { AnatomyModel } from './model.ts'

export interface CameraRequest {
  action: CameraCommand
}

interface Props {
  model: AnatomyModel | undefined
  settings: SceneSettings
  request: CameraRequest | undefined
  onPick: (id: string) => void
}

export default function AnatomyViewport({ model, settings, request, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const controller = useRef<ReturnType<typeof createScene> | undefined>(undefined)
  const pick = useRef(onPick)
  const reportedModel = useRef<AnatomyModel | undefined>(undefined)
  const [layerStatus, setLayerStatus] = useState<{ model: AnatomyModel | undefined; layers: Record<string, 'loading' | 'ready' | 'error'> }>()
  const [contextError, setContextError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => { pick.current = onPick }, [onPick])

  useEffect(() => {
    if (!host.current || !labels.current) return
    try {
      const scene = createScene(host.current, labels.current, id => pick.current(id), layers => {
        setLayerStatus({ model: reportedModel.current, layers })
      }, () => setContextError(true))
      controller.current = scene
      setContextError(false)
      return () => {
        controller.current = undefined
        scene.dispose()
      }
    } catch {
      setContextError(true)
    }
  }, [retry])

  useEffect(() => {
    reportedModel.current = model
    if (model) controller.current?.setModel(model)
  }, [model, retry])

  useEffect(() => {
    controller.current?.settings(settings)
  }, [model, settings, retry])

  useEffect(() => {
    if (request) controller.current?.command(request.action)
  }, [request])

  const activeLayers = settings.layers.filter(id => Boolean(model?.layers[id]))
  const layers = layerStatus?.model === model ? layerStatus?.layers ?? {} : {}
  const hasAsset = activeLayers.some(id => layers[id] === 'ready')
  const loading = model && activeLayers.some(id => !layers[id] || layers[id] === 'loading')
  const assetError = activeLayers.some(id => layers[id] === 'error')

  return <>
    <div
      ref={host}
      className="webgl-host"
      tabIndex={contextError ? -1 : 0}
      role="region"
      aria-label="Interactive 3D anatomy"
      aria-describedby="atlas-camera-help"
      data-anatomy-ready={hasAsset && !contextError}
    />
    <div ref={labels} className="anatomy-markers" aria-hidden="true" hidden={contextError || !hasAsset}>
      {settings.markers.map(({ structure, label }) => (
        <div className="anatomy-marker" key={structure.id} hidden>
          <i />{label && <span>{label}</span>}
        </div>
      ))}
    </div>
    {!contextError && loading && !hasAsset && <div className="canvas-message" role="status">
      <span className="spinner" /> Loading anatomy…
    </div>}
    {!contextError && model && !activeLayers.length && <div className="canvas-message" role="status">
      <strong>No anatomy layers are visible</strong>
      <p>Open Structures to turn on a layer.</p>
    </div>}
    {contextError && <div className="canvas-message" role="status">
      <AlertCircle size={23} />
      <strong>3D viewing is unavailable</strong>
      <p>Use Structures to browse the atlas by name.</p>
      <button type="button" className="button" onClick={() => setRetry(value => value + 1)}><RotateCcw size={15} />Retry 3D</button>
    </div>}
    {!contextError && assetError && <div className={hasAsset ? 'canvas-warning' : 'canvas-message'} role="status">
      <AlertCircle size={18} />
      <span>{hasAsset ? 'Some anatomy layers could not load.' : 'The anatomy assets could not load.'}</span>
      <button type="button" className="button small" onClick={() => controller.current?.retry()}>Retry</button>
    </div>}
  </>
}
