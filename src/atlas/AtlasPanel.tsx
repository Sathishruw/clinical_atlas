import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, BicepsFlexed, Bone, ChevronDown, ChevronRight, Crosshair, HeartPulse, Layers3, Minus, Plus, RotateCcw, Search, UserRound, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AnatomyModel, AnatomyStudy, AnatomyViewId, BodyModel, JointReference, JointRegion, JointStudy, Side, Structure } from './model.ts'
import type { CameraRequest } from './AnatomyViewport.tsx'
import type { CameraCommand, Marker } from './scene.ts'
import { ANATOMY_VIEWS, BONE_STUDY_ID, CLINICAL_ARM_BONES_LAYER, DEFAULT_SKIN_OPACITY, isBodyRegionLayer, JOINTS, layerLabel, MUSCLE_STUDY_ID, ORGAN_STUDY_ID, PATIENT_ATLAS_SYSTEMS } from './model.ts'
import { searchStructures, TISSUES, tissueLabel, tissueOf } from './structureSearch.ts'
import type { Tissue } from './structureSearch.ts'

const AnatomyViewport = lazy(() => import('./AnatomyViewport.tsx'))
const layerIcons = { skin: UserRound, bones: Bone, muscles: BicepsFlexed, organs: HeartPulse }

interface Props {
  atlasLabel: string
  model: AnatomyModel | undefined
  body: BodyModel
  study?: AnatomyStudy
  activePreset?: AnatomyViewId
  availableViews: string[]
  joint?: JointStudy
  jointOptions: JointStudy[]
  ligamentCount: number
  ligamentsOnly: boolean
  onJoint: (region: JointRegion, side?: Side, reference?: JointReference) => void
  onToggleLigaments: () => void
  atlasSkeletonAvailable: boolean
  atlasSkeleton: boolean
  onToggleAtlasSkeleton: () => void
  searchable: Structure[]
  inspectedId?: string
  manifestError: boolean
  clinician: boolean
  layers: string[]
  opacity: number
  markers: Marker[]
  isolatedStructures?: string[]
  associatedAnatomy: boolean
  request?: CameraRequest
  details?: ReactNode
  detailsOpen: boolean
  detailsAvailable: boolean
  onShowDetails: () => void
  onDismissDetails: () => void
  onCamera: (command: CameraCommand) => void
  onBody: (body: BodyModel) => void
  onLayer: (layer: string) => void
  onSystem: (layers: string[], visible: boolean) => void
  onOpacity: (opacity: number) => void
  onShowFullBody: () => void
  onToggleIsolation: () => void
  onPick: (id: string, focus?: boolean, studyId?: string | null) => void
  onExitStudy: () => void
  onShowAnatomyView: (id: AnatomyViewId) => void
  onRetryManifest: () => void
}

export default function AtlasPanel(props: Props) {
  const {
    atlasLabel, model, body, study,
    activePreset, availableViews, joint, jointOptions, ligamentCount, ligamentsOnly, onJoint, onToggleLigaments,
    atlasSkeletonAvailable, atlasSkeleton, onToggleAtlasSkeleton,
    searchable, inspectedId, manifestError, clinician, layers, opacity, markers, isolatedStructures, associatedAnatomy, request,
    details, detailsOpen, detailsAvailable, onShowDetails, onDismissDetails, onCamera, onToggleIsolation,
    onBody, onLayer, onSystem, onOpacity, onShowFullBody, onPick, onExitStudy, onShowAnatomyView, onRetryManifest,
  } = props
  const [structuresOpen, setStructuresOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [section, setSection] = useState('')
  const [tissue, setTissue] = useState<Tissue | ''>('')
  const structuresButton = useRef<HTMLButtonElement>(null)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const drawer = useRef<HTMLElement>(null)

  const settings = useMemo(() => ({ layers, opacity, markers, isolate: isolatedStructures }), [layers, opacity, markers, isolatedStructures])
  const groups = Object.keys(model?.layers ?? {}).filter(id => !isBodyRegionLayer(id) && activePreset !== BONE_STUDY_ID && id !== MUSCLE_STUDY_ID)
  const presetLabel = ANATOMY_VIEWS.find(preset => preset.id === activePreset)?.label
  const clinicalAtlas = !study && !activePreset
  const pairedView = clinicalAtlas
    || (activePreset === BONE_STUDY_ID && !atlasSkeleton) || activePreset === ORGAN_STUDY_ID || joint?.paired
  const sides = new Set(jointOptions.filter(option => option.region === joint?.region).map(option => option.side))
  const elbowReferences = new Set(jointOptions.filter(option => option.region === 'elbow').map(option => option.reference))
  const searchGroups = useMemo(() => [...new Set(searchable.map(structure => structure.layer))], [searchable])
  const searchTissues = useMemo(() => new Set(searchable.map(tissueOf)), [searchable])
  const activeSection = searchGroups.includes(section) ? section : ''
  const activeTissue = ligamentsOnly ? 'ligament' : tissue && searchTissues.has(tissue) ? tissue : ''
  const normalizedQuery = query.trim().toLowerCase()
  const matches = useMemo(() => searchStructures(searchable, query, activeSection, activeTissue), [searchable, query, activeSection, activeTissue])

  useEffect(() => {
    if (structuresOpen) searchInput.current?.focus()
  }, [structuresOpen])

  useEffect(() => {
    if (detailsOpen) drawer.current?.focus()
  }, [detailsOpen, inspectedId])

  function closeStructures(restoreFocus = true) {
    setStructuresOpen(false)
    if (restoreFocus) structuresButton.current?.focus()
  }

  function closeDetails() {
    onDismissDetails()
    detailsButton.current?.focus()
  }

  function selectStructure(structure: Structure) {
    closeStructures(!clinician)
    onPick(structure.id, true, structure.studyId ?? null)
  }

  function chooseJoint(region: JointRegion, side?: Side, reference?: JointReference) {
    closeStructures(false)
    setQuery('')
    setSection('')
    setTissue('')
    onJoint(region, side, reference)
  }

  return <section className={`atlas-panel ${clinician ? '' : 'patient-atlas'}`} aria-labelledby="atlas-heading">
    <div className="atlas-header">
      <h2 id="atlas-heading">{study?.label ?? presetLabel ?? atlasLabel}</h2>
      <div className="atlas-top-controls">
        {!clinicalAtlas && <button type="button" className="button" onClick={() => {
          closeStructures(false)
          onExitStudy()
        }}>{atlasLabel}</button>}
        <label className="select-wrap reference-picker">
          <select aria-label="Detailed anatomy references" value={activePreset ?? ''} onChange={event => {
            const next = ANATOMY_VIEWS.find(preset => preset.id === event.target.value)
            if (next) { closeStructures(false); onShowAnatomyView(next.id) }
          }}>
            <option value="" disabled>Detailed references</option>
            {ANATOMY_VIEWS.map(({ id, label }) => <option value={id} key={id} disabled={!availableViews.includes(id)}>{label}</option>)}
          </select><ChevronDown size={15} />
        </label>
        {pairedView && <div className="segmented" aria-label="Reference model" role="group">
          <button type="button" aria-pressed={body === 'male'} onClick={() => onBody('male')}>Male</button>
          <button type="button" aria-pressed={body === 'female'} onClick={() => onBody('female')}>Female</button>
        </div>}
        <div className="segmented views" aria-label="Camera presets" role="group">
          <button type="button" onClick={() => onCamera('front')}>Front</button>
          <button type="button" onClick={() => onCamera('back')}>Back</button>
        </div>
      </div>
      {clinician && detailsAvailable && <button
        type="button" className="button primary details-toggle" ref={detailsButton}
        aria-expanded={detailsOpen} aria-controls="atlas-details"
        onClick={() => detailsOpen ? closeDetails() : onShowDetails()}
      >Details <ChevronRight size={16} /></button>}
    </div>

    {clinicalAtlas && model && <div className="reference-controls atlas-layer-row">
      <span className="atlas-controls-label">Layers</span>
      <div className="segmented layer-control" role="group" aria-label={`${atlasLabel} layers`}>
        {PATIENT_ATLAS_SYSTEMS.map(system => {
          const available = system.layers.filter(layer => Boolean(model.layers[layer]))
          const visible = available.some(layer => layers.includes(layer) && (layer !== 'surface' || opacity > 0))
          const Icon = layerIcons[system.id]
          return <button key={system.label} type="button" disabled={!available.length} aria-pressed={visible}
            onClick={() => onSystem(system.layers, visible)}><Icon size={15} aria-hidden="true" /> {system.label}</button>
        })}
      </div>
    </div>}

    {activePreset === BONE_STUDY_ID && jointOptions.some(option => option.region === 'elbow') && <div className="reference-controls">
      {atlasSkeletonAvailable && <div className="segmented" role="group" aria-label="Skeleton source">
        <button type="button" aria-pressed={!atlasSkeleton} onClick={() => { if (atlasSkeleton) { closeStructures(false); onToggleAtlasSkeleton() } }}>CT skeleton</button>
        <button type="button" aria-pressed={atlasSkeleton} onClick={() => { if (!atlasSkeleton) { closeStructures(false); onToggleAtlasSkeleton() } }}>Atlas skeleton</button>
      </div>}
      <small>{atlasSkeleton ? 'Adult atlas reference with both elbows.' : 'The CT scans are incomplete at the elbows.'}</small>
      <button className="button small" type="button" onClick={() => chooseJoint('elbow')}>Open elbow detail <ChevronRight size={15} /></button>
    </div>}
    {joint && <div className="reference-controls">
      <label className="select-wrap joint-select"><span>Region</span><select aria-label="Joint region" value={joint.region}
        onChange={event => chooseJoint(event.target.value as JointRegion)}>
        {JOINTS.filter(region => jointOptions.some(option => option.region === region.id)).map(region => <option key={region.id} value={region.id}>{region.label}</option>)}
      </select><ChevronDown size={15} /></label>
      {sides.has('left') && sides.has('right') && <div className="segmented" role="group" aria-label="Joint side">
        <button type="button" aria-pressed={joint.side === 'left'} onClick={() => chooseJoint(joint.region, 'left')}>Left</button>
        <button type="button" aria-pressed={joint.side === 'right'} onClick={() => chooseJoint(joint.region, 'right')}>Right</button>
      </div>}
      {joint.region === 'elbow' && elbowReferences.size > 1 && <div className="segmented" role="group" aria-label="Elbow reference">
        <button type="button" aria-pressed={joint.reference === 'atlas'} onClick={() => chooseJoint('elbow', joint.side, 'atlas')}>Joint atlas</button>
        <button type="button" aria-pressed={joint.reference === 'mri'} onClick={() => chooseJoint('elbow', joint.side, 'mri')}>Bone close-up</button>
      </div>}
      {ligamentCount > 0 && <button className="button overview-button" type="button" aria-pressed={ligamentsOnly} onClick={onToggleLigaments}>Ligaments only</button>}
      <small>{joint.reference === 'mri' ? 'Bone surfaces and forearm interosseous membrane.'
        : ligamentCount ? `${ligamentCount} ${ligamentCount === 1 ? 'ligament structure' : 'ligament structures'} in this reference.` : 'Ligament coverage is unavailable for this region.'}</small>
    </div>}

    <div className="viewer-stage">
      {manifestError ? <div className="canvas-message" role="status">
        <strong>{presetLabel ? `${presetLabel} could not load` : 'Reference anatomy could not load'}</strong>
        <button type="button" className="button" onClick={onRetryManifest}>Retry</button>
      </div> : !model ? <div className="canvas-message" role="status"><span className="spinner" />Loading anatomy…</div> :
        <Suspense fallback={<div className="canvas-message" role="status"><span className="spinner" />Loading viewer…</div>}>
          <AnatomyViewport model={model} settings={settings} request={request} onPick={onPick} />
        </Suspense>}
      {(clinicalAtlas || study) && <span className="stage-caption"><Activity size={14} /> {study?.caption ?? 'Adult reference anatomy'}</span>}
      {markers.length > 0 && <span className="stage-selection"><i /> {associatedAnatomy ? 'Associated anatomy' : 'Selected anatomy'}</span>}
      {detailsOpen && clinician && (
        <aside id="atlas-details" className="details-drawer" aria-label="Details" tabIndex={-1} ref={drawer}
          onKeyDown={event => { if (event.key === 'Escape') closeDetails() }}>
          <button type="button" className="button icon drawer-close" aria-label="Close details" onClick={closeDetails}><X size={18} /></button>
          {details}
        </aside>
      )}

      {structuresOpen && <section className="structure-popover" id="atlas-structures" aria-label="Structures"
        onKeyDown={event => { if (event.key === 'Escape') closeStructures() }}>
        <div className="popover-heading"><h3>Structures</h3><button type="button" className="button icon" aria-label="Close structures" onClick={() => closeStructures()}><X size={17} /></button></div>
        <label className="search-field"><Search size={16} /><input ref={searchInput} value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && matches.length) selectStructure(matches[0]) }} placeholder="Search anatomy" aria-label="Search anatomy" /></label>
        <div className="structure-filters">
          <select aria-label="Filter structures by system" value={activeSection} onChange={event => setSection(event.target.value)}>
            <option value="">All systems</option>{searchGroups.map(id => <option key={id} value={id}>{layerLabel(id)}</option>)}
          </select>
          <select aria-label="Filter structures by tissue" value={activeTissue} disabled={ligamentsOnly} onChange={event => setTissue(event.target.value as Tissue | '')}>
            <option value="">All tissues</option>{Object.entries(TISSUES).filter(([id]) => searchTissues.has(id as Tissue)).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </div>
        {groups.length > 0 && <details className="visibility-settings">
          <summary>Visible systems</summary>
          <fieldset className="layer-list" aria-label="Visible systems">
            {groups.map(id => <label className="layer-option" key={id}>
              <input type="checkbox" checked={layers.includes(id)} onChange={() => onLayer(id)} />{layerLabel(id)}
            </label>)}
          </fieldset>
        </details>}
        <div className="structure-list-heading">
          <strong aria-live="polite">{normalizedQuery || activeTissue || activeSection ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}` : 'Browse anatomy'}</strong>
        </div>
        <ul className="structure-list">
          {matches.slice(0, 60).map(structure => <li key={`${structure.studyId ?? 'body'}:${structure.id}`}>
            <button type="button" onClick={() => selectStructure(structure)}>
              <span>{structure.label}{(tissueLabel(structure) || (!activePreset && structure.studyId)) && <small>{[tissueLabel(structure), structure.studyId === 'upper-limb' && 'Upper arm study', !activePreset && structure.studyId === MUSCLE_STUDY_ID && 'Muscular system'].filter(Boolean).join(' · ')}</small>}</span><ChevronRight size={15} />
            </button>
          </li>)}
        </ul>
        {matches.length === 0 && <p className="muted small-text">No matching structures in the available models.</p>}
        {matches.length > 60 && <p className="muted small-text">Showing 60 of {matches.length}. Refine your search to see more.</p>}
      </section>}
    </div>

    <div className="atlas-tools">
      <button ref={structuresButton} className="button" type="button" aria-controls="atlas-structures" aria-expanded={structuresOpen} disabled={!model}
        onClick={() => {
          if (structuresOpen) closeStructures()
          else {
            if (detailsOpen) onDismissDetails()
            setStructuresOpen(true)
          }
        }}><Layers3 size={17} /> Structures <ChevronDown size={14} /></button>
      {clinicalAtlas && model?.layers[CLINICAL_ARM_BONES_LAYER] &&
        <button type="button" className="button overview-button" aria-pressed={layers.includes(CLINICAL_ARM_BONES_LAYER)}
          title="Humerus, radius, and ulna fitted to this reference pose" onClick={() => onLayer(CLINICAL_ARM_BONES_LAYER)}><Bone size={16} /> Arm bones</button>}
      {clinician && clinicalAtlas && <label className="opacity-control">
        <span>Skin opacity</span><input type="range" min="0" max="100" value={layers.includes('surface') ? Math.round(opacity * 100) : 0} onChange={event => onOpacity(Number(event.target.value) / 100)} />
        <output>{layers.includes('surface') ? Math.round(opacity * 100) : 0}%</output>
      </label>}
      {clinicalAtlas && (!layers.includes('surface') || opacity < DEFAULT_SKIN_OPACITY || Boolean(isolatedStructures?.length)) &&
        <button type="button" className="button" onClick={onShowFullBody}>Show full body</button>}
      <span className="tools-spacer" />
      {associatedAnatomy && markers.length > 0 && <button className="button" type="button" aria-pressed={Boolean(isolatedStructures?.length)} onClick={onToggleIsolation}>{isolatedStructures?.length ? 'Show context' : 'Isolate'}</button>}
      {markers.length > 0 && <button className="button focus-button" type="button" onClick={() => onCamera('focus')}><Crosshair size={16} /> Focus<span className="large-only"> selection</span></button>}
      <button className="button reset-button" type="button" onClick={() => onCamera('reset')}><RotateCcw size={15} /> Reset<span className="large-only"> view</span></button>
      <div className="segmented zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" onClick={() => onCamera('zoom-out')}><Minus size={18} /></button>
        <button type="button" aria-label="Zoom in" onClick={() => onCamera('zoom-in')}><Plus size={18} /></button>
      </div>
    </div>
    <p id="atlas-camera-help" className="sr-only">Drag or use arrow keys to rotate. Use plus and minus to zoom and Home to reset.</p>
  </section>
}
