import {
  AgXToneMapping, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three'
import type { Material, Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { AnatomyModel, Structure } from './model.ts'
import { DEFAULT_SKIN_OPACITY, isBodyRegionLayer } from './model.ts'

export interface Marker {
  structure: Structure
  label: string
}

export interface SceneSettings {
  layers: string[]
  opacity: number
  markers: Marker[]
  isolate?: string[]
}

export type CameraCommand = 'front' | 'back' | 'reset' | 'zoom-in' | 'zoom-out' | 'focus' | 'focus-back'
type CameraFrame = 'front' | 'back' | 'reset'
type LayerStatus = 'loading' | 'ready' | 'error'
type Status = Record<string, LayerStatus>

interface MeshAppearance {
  material: Material
  emissive?: Color
  emissiveIntensity?: number
  color?: Color
  opacity: number
  transparent: boolean
  depthWrite: boolean
}

interface Layer {
  root: Group
  meshes: { object: Mesh; id?: string; appearance: MeshAppearance[] }[]
}

interface LoadedModel {
  model: AnatomyModel
  box: Box3
  controller: AbortController
  layers: Map<string, Layer>
  status: Status
  structures: Map<string, Structure>
}

const focusColor = new Color('#d98b13')
const skinColor = new Color('#9fb8b8')
const minimumDistance = 0.025

function boundsOf(structures: Structure[]): Box3 {
  const box = new Box3()
  for (const { bounds } of structures) {
    box.expandByPoint(new Vector3(...bounds.min))
    box.expandByPoint(new Vector3(...bounds.max))
  }
  return box
}

function disposeLayer(root: Object3D) {
  const geometries = new Set<Mesh['geometry']>()
  const materials = new Set<Material>()
  root.traverse(object => {
    if (!(object instanceof Mesh)) return
    geometries.add(object.geometry)
    const meshMaterials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of meshMaterials) materials.add(material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}

export function createScene(
  host: HTMLDivElement,
  labels: HTMLDivElement,
  onPick: (id: string) => void,
  onStatus: (status: Status) => void,
  onLoss: () => void,
) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = AgXToneMapping
  renderer.toneMappingExposure = 1.24
  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)

  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 1, 0.005, 25)
  camera.position.set(0, 0.9, 3.6)

  const controls = new OrbitControls(camera, canvas)
  controls.minDistance = minimumDistance
  controls.maxDistance = 12
  controls.enableDamping = false
  controls.target.set(0, 0.9, 0)
  controls.update()

  const key = new DirectionalLight('#fff6ec', 2.9)
  key.position.set(-2.8, 4, 4)
  const fill = new DirectionalLight('#c2dcff', 1.15)
  fill.position.set(3.6, 0.8, 3)
  const rim = new DirectionalLight('#9ec7ff', 2.35)
  rim.position.set(1.6, 3, -4)
  const ambient = new HemisphereLight('#e0edff', '#667587', 1.25)
  scene.add(ambient, key, fill, rim)

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const ray = new Raycaster()
  let active: LoadedModel | undefined
  let settings: SceneSettings = { layers: [], markers: [], opacity: DEFAULT_SKIN_OPACITY }
  let frame = 0
  let stopped = false
  let autoFrame: CameraFrame | undefined
  let firstPointer: { x: number; y: number; id: number } | undefined
  const viewDirection = () => camera.position.clone().sub(controls.target).normalize()

  function draw() {
    frame = 0
    if (stopped) return
    renderer.render(scene, camera)
    const width = host.clientWidth
    const height = host.clientHeight
    for (const [index, { structure }] of settings.markers.entries()) {
      const element = labels.children.item(index) as HTMLElement | null
      if (!element) continue
      const point = boundsOf([structure]).getCenter(new Vector3()).project(camera)
      element.hidden = !active?.layers.get(structure.layer)?.root.visible
        || Math.abs(point.x) >= 0.98 || Math.abs(point.y) >= 0.98 || Math.abs(point.z) >= 1
      element.style.left = `${(point.x + 1) * width / 2}px`
      element.style.top = `${(1 - point.y) * height / 2}px`
      element.classList.toggle('marker-flip', point.x > 0.44)
    }
  }

  function requestDraw() {
    if (!frame && !stopped) frame = requestAnimationFrame(draw)
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host
    if (!width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    renderer.setSize(width, height, false)
    if (autoFrame) frameModel(autoFrame)
    requestDraw()
  }

  function fit(box: Box3, direction: Vector3, padding: number) {
    if (box.isEmpty()) return
    const center = box.getCenter(new Vector3())
    const halfSize = box.getSize(new Vector3()).multiplyScalar(0.5)
    const tangent = Math.tan(camera.fov * Math.PI / 360)
    const horizontal = new Vector3(0, 1, 0).cross(direction).normalize()
    const vertical = new Vector3().crossVectors(direction, horizontal)
    const corner = new Vector3()
    let distance = 0.07
    // Account for the depth of every box corner in the chosen orientation.
    for (const x of [-halfSize.x, halfSize.x]) {
      for (const y of [-halfSize.y, halfSize.y]) {
        for (const z of [-halfSize.z, halfSize.z]) {
          corner.set(x, y, z)
          const width = Math.abs(corner.dot(horizontal)) / (tangent * camera.aspect)
          const height = Math.abs(corner.dot(vertical)) / tangent
          distance = Math.max(distance, corner.dot(direction) + Math.max(width, height) * padding)
        }
      }
    }
    controls.target.copy(center)
    camera.position.copy(center).addScaledVector(direction, distance)
    controls.update()
    requestDraw()
  }

  function isWithin(id: string | undefined, ancestor: string) {
    let next = id
    while (next) {
      if (next === ancestor) return true
      next = active?.structures.get(next)?.parentId
    }
    return false
  }

  function frameModel(mode: CameraFrame) {
    if (!active) return
    fit(active.box, new Vector3(0, 0, mode === 'back' ? -1 : 1), 1.14)
  }

  function releaseAutoFrame() {
    autoFrame = undefined
  }

  function refresh() {
    if (!active) return
    const targets = settings.markers.map(marker => marker.structure.id)
    for (const [id, layer] of active.layers) {
      layer.root.visible = settings.layers.includes(id)
      const isSurface = id === 'surface'
      const isBodyRegion = isBodyRegionLayer(id)
      for (const { object, id: structureId, appearance } of layer.meshes) {
        const structure = structureId ? active.structures.get(structureId) : undefined
        const selected = targets.some(target => isWithin(structureId, target))
        const isolated = !settings.isolate?.length || settings.isolate.some(target => isWithin(structureId, target))
        const translucentCapsule = !selected && structure?.tissue === 'joint capsule'
        object.visible = isolated && (!active.model.onlyListedMeshes || Boolean(structureId))
          && (!isSurface || settings.opacity > 0) && (!isBodyRegion || selected)

        for (const state of appearance) {
          const material = state.material
          const transparent = isSurface || translucentCapsule || state.transparent
          if (material.transparent !== transparent) {
            material.transparent = transparent
            material.needsUpdate = true
          }
          material.depthWrite = !(isSurface || translucentCapsule) && state.depthWrite
          material.opacity = isSurface ? settings.opacity : translucentCapsule ? 0.25 : state.opacity
          if (isBodyRegion) {
            material.polygonOffset = true
            material.polygonOffsetFactor = -1
            material.polygonOffsetUnits = -1
          }
          if (!(material instanceof MeshStandardMaterial)) continue
          if (state.color) material.color.copy(isSurface ? skinColor : state.color)
          if (selected && !isSurface) {
            material.color.lerp(focusColor, 0.51)
            material.emissive.copy(focusColor)
            material.emissiveIntensity = 0.37
          } else if (state.emissive) {
            material.emissive.copy(state.emissive)
            material.emissiveIntensity = state.emissiveIntensity ?? 0
          }
        }
      }
    }
    requestDraw()
  }

  async function loadLayer(state: LoadedModel, id: string, path: string) {
    state.status[id] = 'loading'
    onStatus({ ...state.status })
    try {
      const response = await fetch(path, { signal: state.controller.signal })
      if (!response.ok) throw new Error('Anatomy asset is unavailable.')
      const { scene: root } = await loader.parseAsync(await response.arrayBuffer(), '')
      if (active !== state || stopped) {
        disposeLayer(root)
        return
      }
      for (const { id: structureId, nodeName, layer } of state.structures.values()) {
        if (layer === id) {
          const node = root.getObjectByName(nodeName)
          if (!node) continue
          node.userData.atlasId = structureId
        }
      }

      // glTF shares materials across meshes, so give each mesh its own selection state.
      const originals = new Set<Material>()
      const meshes: Layer['meshes'] = []
      root.traverse(object => {
        if (!(object instanceof Mesh)) return
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        const clones = materials.map(material => {
          originals.add(material)
          return material.clone()
        })
        object.material = Array.isArray(object.material) ? clones : clones[0]
        let tagged: Object3D | null = object
        while (tagged && !tagged.userData.atlasId) tagged = tagged.parent
        const appearance = clones.map(material => ({
          material,
          opacity: material.opacity,
          transparent: material.transparent,
          depthWrite: material.depthWrite,
          ...(material instanceof MeshStandardMaterial ? {
            emissive: material.emissive.clone(),
            emissiveIntensity: material.emissiveIntensity,
            color: material.color.clone(),
          } : {}),
        }))
        meshes.push({ object, id: tagged?.userData.atlasId as string | undefined, appearance })
      })
      for (const original of originals) original.dispose()
      state.layers.set(id, { root, meshes })
      state.status[id] = 'ready'
      scene.add(root)
      refresh()
    } catch {
      if (active !== state || stopped) return
      state.status[id] = 'error'
    }
    onStatus({ ...state.status })
  }

  function loadVisible() {
    if (!active) return
    for (const id of settings.layers) {
      const layer = active.model.layers[id]
      if (layer && !active.status[id]) void loadLayer(active, id, layer.url)
    }
  }

  function clear() {
    if (!active) return
    active.controller.abort()
    for (const { root } of active.layers.values()) {
      root.removeFromParent()
      disposeLayer(root)
    }
    active = undefined
  }

  function command(action: CameraCommand) {
    if (!active) return
    switch (action) {
      case 'reset':
      case 'front':
      case 'back':
        autoFrame = action
        frameModel(action)
        break
      case 'focus':
      case 'focus-back':
        releaseAutoFrame()
        fit(boundsOf(settings.markers.map(marker => marker.structure)),
          action === 'focus-back' ? new Vector3(0, 0, -1) : viewDirection(), 1.3)
        break
      case 'zoom-in':
      case 'zoom-out': {
        releaseAutoFrame()
        const scale = action === 'zoom-in' ? 0.78 : 1 / 0.78
        const distance = Math.max(minimumDistance, Math.min(12, camera.position.distanceTo(controls.target) * scale))
        camera.position.copy(controls.target).addScaledVector(viewDirection(), distance)
        controls.update()
        break
      }
    }
    requestDraw()
  }

  function keyboard(event: KeyboardEvent) {
    const commands: Record<string, CameraCommand> = { '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', Home: 'reset' }
    if (commands[event.key]) {
      event.preventDefault()
      command(commands[event.key])
      return
    }
    if (!event.key.startsWith('Arrow')) return
    event.preventDefault()
    releaseAutoFrame()
    const direction = viewDirection()
    const distance = camera.position.distanceTo(controls.target)
    const yaw = Math.atan2(direction.x, direction.z) + (event.key === 'ArrowRight' ? 0.16 : event.key === 'ArrowLeft' ? -0.16 : 0)
    const pitch = Math.max(-1.45, Math.min(1.45, Math.asin(direction.y) + (event.key === 'ArrowUp' ? 0.16 : event.key === 'ArrowDown' ? -0.16 : 0)))
    direction.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    camera.position.copy(controls.target).addScaledVector(direction, distance)
    controls.update()
    requestDraw()
  }

  function pointerDown(event: PointerEvent) {
    firstPointer = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : undefined
  }

  function pointerUp(event: PointerEvent) {
    const start = firstPointer
    firstPointer = undefined
    if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return

    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera)
    const visible = [...(active?.layers.values() ?? [])].flatMap(layer => layer.root.visible ? layer.meshes.filter(mesh => mesh.object.visible && mesh.id) : [])
    const byObject = new Map(visible.map(mesh => [mesh.object, mesh.id]))
    const hits = ray.intersectObjects(visible.map(mesh => mesh.object), false)
    const hit = hits.find(({ object }) => {
      const structure = active?.structures.get(byObject.get(object as Mesh) ?? '')
      return structure && structure.layer !== 'surface' && structure.tissue !== 'joint capsule'
    }) ?? hits[0]
    let id = hit && byObject.get(hit.object as Mesh)
    if (id === 'skin' && hit) {
      // Pick regions cut from the same surface when the ray reaches unmarked skin.
      const regions = [...(active?.layers ?? [])].flatMap(([layerId, layer]) =>
        isBodyRegionLayer(layerId) && layer.root.visible ? layer.meshes.filter(mesh => mesh.id) : [])
      const regionHit = ray.intersectObjects(regions.map(mesh => mesh.object), false)[0]
      if (regionHit && Math.abs(regionHit.distance - hit.distance) < 0.001) {
        id = regions.find(mesh => mesh.object === regionHit.object)?.id ?? id
      }
    }
    if (id) onPick(id)
  }

  function contextLost(event: Event) {
    event.preventDefault()
    onLoss()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', requestDraw)
  controls.addEventListener('start', releaseAutoFrame)
  host.addEventListener('keydown', keyboard)
  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointerup', pointerUp)
  canvas.addEventListener('webglcontextlost', contextLost)
  resize()

  return {
    setModel(model: AnatomyModel) {
      clear()
      const surface = model.structures.filter(structure => structure.id === 'skin')
      active = {
        model, layers: new Map(), status: {}, controller: new AbortController(),
        structures: new Map(model.structures.map(structure => [structure.id, structure])),
        box: model.cameraBounds ? new Box3(new Vector3(...model.cameraBounds.min), new Vector3(...model.cameraBounds.max))
          : boundsOf(surface.length ? surface : model.structures),
      }
      onStatus({})
      command('reset')
    },
    settings(next: SceneSettings) {
      settings = next
      refresh()
      loadVisible()
    },
    command,
    retry() {
      if (!active) return
      for (const [id, status] of Object.entries(active.status)) {
        if (status === 'error') delete active.status[id]
      }
      loadVisible()
    },
    dispose() {
      stopped = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      host.removeEventListener('keydown', keyboard)
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointerup', pointerUp)
      canvas.removeEventListener('webglcontextlost', contextLost)
      controls.removeEventListener('start', releaseAutoFrame)
      controls.dispose()
      clear()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
