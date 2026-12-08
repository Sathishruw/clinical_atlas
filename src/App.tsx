import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertCircle, ChevronDown, ChevronRight, ClipboardPaste, Database, FileUp, X } from 'lucide-react'
import AtlasPanel from './atlas/AtlasPanel.tsx'
import { ANATOMY_VIEWS, BONE_STUDY_ID, DEFAULT_LAYERS, DEFAULT_SKIN_OPACITY, JOINT_STUDY_ID, MUSCLE_STUDY_ID, initialJoint, initialStudyId, loadAtlas, studyFor, targetsFor } from './atlas/model.ts'
import type { AnatomyStudy, AnatomyViewId, BodyModel, JointReference, JointRegion, JointStudy, Side } from './atlas/model.ts'
import type { CameraRequest } from './atlas/AnatomyViewport.tsx'
import type { CameraCommand, Marker } from './atlas/scene.ts'
import { tissueOf } from './atlas/structureSearch.ts'
import { ANATOMY_REGIONS, importFhirConditions, MUSCLE_CODE_EXAMPLES, parseProblemLines, resolveProblem } from './clinical/index.ts'
import type { ClinicalProblem, ResolvedProblem } from './clinical/index.ts'
import { ProblemDetails, StructureDetails } from './ProblemViews.tsx'

const muscleCodeExamples = MUSCLE_CODE_EXAMPLES.map(resolveProblem)
const emptyMarkers: Marker[] = []
const emptyStudies: AnatomyStudy[] = []
const emptyJoints: JointStudy[] = []

function findJoint(options: JointStudy[], { region, side, reference }: ReturnType<typeof initialJoint>) {
  const matches = options.filter(option => option.region === region)
  return matches.find(option => option.side === side && option.reference === reference)
    ?? matches.find(option => option.reference === reference) ?? matches.find(option => option.side === side) ?? matches[0]
}

function addLayers(existing: string[], required: string[]) {
  const missing = required.filter(id => !existing.includes(id))
  return missing.length ? [...new Set([...existing, ...missing])] : existing
}

interface Notice { message: string; details?: string[]; error?: boolean }

function codeSubtitle(result: ResolvedProblem) {
  return result.code ?? (result.problem.codings.length ? 'Source coding available' : 'Problem name')
}

export default function App() {
  const [body, setBody] = useState<BodyModel>('female')
  const [problems, setProblems] = useState<ClinicalProblem[]>([])
  const [problemId, setProblemId] = useState<string>()
  const [muscleExampleId, setMuscleExampleId] = useState<string>()
  const [structureId, setStructureId] = useState<string>()
  const [isolated, setIsolated] = useState<string[]>()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [layers, setLayers] = useState(DEFAULT_LAYERS)
  const [opacity, setOpacity] = useState(DEFAULT_SKIN_OPACITY)
  const [camera, setCamera] = useState<CameraRequest>()
  const [atlas, setAtlas] = useState<Awaited<ReturnType<typeof loadAtlas>>>()
  const [studyId, setStudyId] = useState<string | undefined>(() => initialStudyId(window.location.search))
  const [joint, setJoint] = useState(() => initialJoint(window.location.search))
  const [atlasBones, setAtlasBones] = useState(() => new URLSearchParams(window.location.search).get('skeleton') === 'atlas')
  const [ligamentsOnly, setLigamentsOnly] = useState(false)
  const [manifestError, setManifestError] = useState(false)
  const [manifestAttempt, setManifestAttempt] = useState(0)
  const [notice, setNotice] = useState<Notice>()
  const [filter, setFilter] = useState('all')
  const [showPaste, setShowPaste] = useState(false)
  const [importing, setImporting] = useState(false)
  const datasetRevision = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const manifest = atlas?.manifest
  const studies = atlas?.studies ?? emptyStudies
  const pairedStudies = atlas?.pairedStudies[body] ?? emptyStudies
  const jointOptions = atlas?.jointStudies[body] ?? emptyJoints
  const jointStudy = findJoint(jointOptions, joint) ?? jointOptions[0]
  const alternateSkeleton = atlasBones ? atlas?.atlasSkeleton : undefined
  const availableStudies = [...studies, ...(alternateSkeleton ? [alternateSkeleton] : []), ...pairedStudies, ...(jointStudy ? [jointStudy] : [])]
  const wholeBody = manifest?.models[body]
  const muscleExamplesView = studyId === MUSCLE_STUDY_ID
  const muscleStudy = studies.find(item => item.id === MUSCLE_STUDY_ID)
  const explicitPreset = ANATOMY_VIEWS.find(preset => preset.id === studyId)
  const explicitStudy = availableStudies.find(item => item.id === studyId)
  const resolved = useMemo(() => problems.map(resolveProblem), [problems])
  const clinicalCurrent = resolved.find(result => result.problem.id === problemId)
  const clinicalStudy = studyFor(wholeBody, studies, clinicalCurrent?.regions ?? [])
  const study = explicitPreset ? explicitStudy : explicitStudy ?? clinicalStudy
  const activePreset = explicitPreset ?? ANATOMY_VIEWS.find(preset => preset.id === study?.id)
  const muscleView = activePreset?.id === MUSCLE_STUDY_ID
  const jointView = activePreset?.id === JOINT_STUDY_ID ? jointStudy : undefined
  const model = activePreset ? study?.model : study?.model ?? wholeBody
  const current = muscleExamplesView ? muscleCodeExamples.find(example => example.problem.id === muscleExampleId)
    : jointView || (explicitPreset && !targetsFor(model, clinicalCurrent?.regions ?? []).length) ? undefined : clinicalCurrent
  const searchable = useMemo(() => {
    if (activePreset && !muscleView) return model?.structures ?? []
    const reference = muscleView ? [] : wholeBody?.structures ?? []
    const referenceIds = new Set(reference.map(structure => structure.id))
    const regional = studies.flatMap(item => item.model.structures.filter(structure => item === study || !referenceIds.has(structure.id)))
    return [...reference, ...regional]
  }, [activePreset, model, muscleView, studies, study, wholeBody])
  const inspected = model?.structures.find(item => item.id === structureId)
  const ligaments = useMemo(() => jointView?.model.structures.filter(structure => structure.tissue === 'ligament') ?? [], [jointView])
  const ligamentIds = useMemo(() => ligaments.map(structure => structure.id), [ligaments])
  const targets = useMemo(() => targetsFor(model, current?.regions ?? []), [current, model])
  const locationNames = targets.length ? (current?.regions ?? []).map(region => ANATOMY_REGIONS[region]) : []
  const markers = useMemo(() => {
    if (inspected) return layers.includes(inspected.layer) ? [{ structure: inspected, label: inspected.label }] : emptyMarkers
    const visible = targets.filter(structure => layers.includes(structure.layer))
    return visible.length ? visible.map((structure, index) => ({
      structure, label: index === 0 && current?.regions[0] ? ANATOMY_REGIONS[current.regions[0]] : '',
    })) : emptyMarkers
  }, [current, inspected, layers, targets])
  const visibleProblems = resolved.filter(result => filter === 'all' || (filter === 'mapped') === (result.visualStatus === 'mapped'))
  const showCaseProblems = !muscleExamplesView || problems.length > 0
  const structureExamples = inspected ? muscleCodeExamples.filter(example => targetsFor(model, example.regions).some(target => (
    target.id === inspected.id || target.parentId === inspected.id || inspected.parentId === target.id
  ))) : []

  useEffect(() => {
    if (targets.length) setLayers(existing => addLayers(existing, targets.map(item => item.layer)))
  }, [targets])

  useEffect(() => {
    if (study) setLayers(existing => addLayers(existing, Object.keys(study.model.layers)))
  }, [study])

  useEffect(() => {
    const url = new URL(window.location.href)
    const before = url.search
    const query = explicitPreset?.query ?? 'overview'
    if (url.searchParams.has('view') || query !== 'overview') url.searchParams.set('view', query)
    if (url.searchParams.get('case') === 'timeline') {
      url.searchParams.delete('case')
      url.searchParams.delete('date')
    }
    for (const param of ['anatomy', 'skin', 'pediatric-view']) url.searchParams.delete(param)
    if (explicitPreset?.id === JOINT_STUDY_ID) {
      url.searchParams.set('joint', jointView?.region ?? joint.region)
      if (jointView && !jointView.side) url.searchParams.delete('side')
      else url.searchParams.set('side', jointView?.side ?? joint.side)
      if ((jointView?.reference ?? joint.reference) === 'mri') url.searchParams.set('reference', 'mri')
      else url.searchParams.delete('reference')
    } else {
      url.searchParams.delete('joint')
      url.searchParams.delete('side')
      url.searchParams.delete('reference')
    }
    if (explicitPreset?.id === BONE_STUDY_ID && atlasBones) url.searchParams.set('skeleton', 'atlas')
    else url.searchParams.delete('skeleton')
    if (url.search !== before) window.history.replaceState(window.history.state, '', url)
  }, [atlasBones, explicitPreset, joint, jointView])

  useEffect(() => {
    const controller = new AbortController()
    loadAtlas(controller.signal).then(data => {
      setAtlas(data)
      setManifestError(false)
    }).catch(() => { if (!controller.signal.aborted) setManifestError(true) })
    return () => controller.abort()
  }, [manifestAttempt])

  function cameraAction(action: CameraCommand) { setCamera({ action }) }

  function clearInspection() {
    setStructureId(undefined)
    setIsolated(undefined)
  }

  function reveal(targetLayers: string[]) {
    setLayers(existing => addLayers(existing, targetLayers))
  }

  function setSkinOpacity(next: number) {
    setOpacity(next)
    if (next > 0) reveal(['surface'])
  }

  function toggleLayer(id: string) {
    if (id === 'surface' && !layers.includes(id) && opacity === 0) setOpacity(DEFAULT_SKIN_OPACITY)
    setLayers(existing => existing.includes(id) ? existing.filter(layer => layer !== id) : [...existing, id])
  }

  function toggleSystem(ids: string[], visible: boolean) {
    if (ids.length === 1 && ids[0] === 'surface') {
      if (opacity === 0 && layers.includes('surface')) setSkinOpacity(DEFAULT_SKIN_OPACITY)
      else toggleLayer('surface')
      return
    }
    setLayers(existing => visible ? existing.filter(layer => !ids.includes(layer)) : addLayers(existing, ids))
  }

  function showFullBody() {
    setIsolated(undefined)
    setSkinOpacity(Math.max(opacity, DEFAULT_SKIN_OPACITY))
    cameraAction('reset')
  }

  function changeBody(next: BodyModel) {
    setBody(next)
    clearInspection()
    setLigamentsOnly(false)
    reveal(targetsFor(manifest?.models[next], current?.regions ?? []).map(item => item.layer))
    cameraAction('reset')
  }

  function selectProblem(id: string) {
    clearInspection()
    setMuscleExampleId(undefined)
    setProblemId(id)
    const result = resolved.find(item => item.problem.id === id)
    const nextRegions = result?.regions ?? []
    setStudyId(undefined)
    const nextStudy = studyFor(wholeBody, studies, nextRegions)
    reveal(nextStudy ? Object.keys(nextStudy.model.layers) : targetsFor(wholeBody, nextRegions).map(item => item.layer))
    cameraAction(nextStudy?.id === MUSCLE_STUDY_ID || nextRegions.some(region => region.startsWith('triceps.')) ? 'focus-back' : 'reset')
  }

  function selectMuscleExample(id: string) {
    const example = muscleCodeExamples.find(item => item.problem.id === id)
    if (!example || !muscleStudy) return
    setStudyId(MUSCLE_STUDY_ID)
    setMuscleExampleId(id)
    clearInspection()
    setDetailsOpen(true)
    reveal(Object.keys(muscleStudy.model.layers))
    cameraAction(example.regions.length ? 'focus-back' : 'reset')
  }

  function selectStructure(id: string, focus = false, destination: string | null | undefined = study?.id) {
    const nextStudy = availableStudies.find(item => item.id === destination)
    const destinationModel = nextStudy?.model ?? wholeBody
    const structure = destinationModel?.structures.find(item => item.id === id)
    if (!structure) return
    setMuscleExampleId(undefined)
    if (!ANATOMY_VIEWS.some(preset => preset.id === nextStudy?.id)) setProblemId(undefined)
    setDetailsOpen(true)
    setStudyId(nextStudy?.id)
    setStructureId(id)
    const tissue = tissueOf(structure)
    if (tissue !== 'ligament') setLigamentsOnly(false)
    setIsolated(focus && (tissue === 'ligament' || tissue === 'tendon' || tissue === 'cartilage') ? [id] : undefined)
    if (structure.layer === 'surface' && opacity === 0) setSkinOpacity(DEFAULT_SKIN_OPACITY)
    reveal(nextStudy && nextStudy.id !== study?.id ? Object.keys(nextStudy.model.layers) : [structure.layer])
    if (focus) {
      const posterior = nextStudy && (structure.id.startsWith('triceps') || structure.id === 'muscle-body-triceps-brachii')
      cameraAction(posterior ? 'focus-back' : 'focus')
    }
  }

  function exitStudy() {
    setStudyId(undefined)
    setMuscleExampleId(undefined)
    if (clinicalStudy) setProblemId(undefined)
    clearInspection()
    setDetailsOpen(false)
    cameraAction('reset')
  }

  function showAnatomyView(id: AnatomyViewId) {
    const destination = availableStudies.find(item => item.id === id)
    if (!destination || activePreset?.id === id) return
    setStudyId(id)
    setMuscleExampleId(undefined)
    setLigamentsOnly(false)
    clearInspection()
    setDetailsOpen(false)
    reveal(Object.keys(destination.model.layers))
    cameraAction('reset')
  }

  function selectJoint(region: JointRegion, side: Side = joint.side, reference: JointReference = region === joint.region ? joint.reference : 'atlas') {
    const destination = findJoint(jointOptions, { region, side, reference })
    if (!destination) return
    setJoint({ region, side: destination.side ?? side, reference: destination.reference })
    setStudyId(JOINT_STUDY_ID)
    setMuscleExampleId(undefined)
    setLigamentsOnly(false)
    clearInspection()
    setDetailsOpen(false)
    reveal(Object.keys(destination.model.layers))
    cameraAction('reset')
  }

  function toggleLigaments() {
    if (!ligamentsOnly) reveal(ligaments.map(structure => structure.layer))
    setLigamentsOnly(value => !value)
    clearInspection()
    setDetailsOpen(false)
  }

  function toggleAtlasSkeleton() {
    setAtlasBones(value => !value)
    clearInspection()
    setDetailsOpen(false)
    cameraAction('reset')
  }

  function replaceProblems(entries: ClinicalProblem[]) {
    datasetRevision.current++
    setProblems(entries)
    setProblemId(entries[0]?.id)
    setMuscleExampleId(undefined)
    setFilter('all')
    setDetailsOpen(false)
    setStudyId(undefined)
    setNotice(undefined)
    clearInspection()
    const first = entries[0] ? resolveProblem(entries[0]) : undefined
    const nextRegions = first?.regions ?? []
    const nextStudy = studyFor(wholeBody, studies, nextRegions)
    const nextLayers = nextStudy ? Object.keys(nextStudy.model.layers) : targetsFor(wholeBody, nextRegions).map(item => item.layer)
    setLayers(addLayers(DEFAULT_LAYERS, nextLayers))
    cameraAction(nextStudy?.id === MUSCLE_STUDY_ID || nextRegions.some(region => region.startsWith('triceps.')) ? 'focus-back' : 'reset')
  }

  async function importFile(file: File) {
    if (file.size > 5_000_000) {
      setNotice({ message: 'Choose a FHIR JSON file smaller than 5 MB.', error: true })
      return
    }
    setImporting(true)
    const revision = datasetRevision.current
    try {
      const result = importFhirConditions(JSON.parse(await file.text()))
      if (versionChanged()) return
      if (result.error || result.problems.length === 0) {
        setNotice({ message: result.error ?? 'This file has no conditions to show.', details: result.warnings, error: true })
        return
      }
      replaceProblems(result.problems)
      setNotice({ message: `Imported ${result.problems.length} ${result.problems.length === 1 ? 'condition' : 'conditions'}.`, details: result.warnings })
    } catch {
      if (!versionChanged()) setNotice({ message: 'The file could not be read as FHIR JSON.', error: true })
    } finally { setImporting(false) }

    function versionChanged() { return datasetRevision.current !== revision }
  }

  const availableDetails = Boolean(inspected || current)
  const details = inspected ? <StructureDetails
    structure={inspected} children={model?.structures.filter(item => item.parentId === inspected.id) ?? []}
    parent={model?.structures.find(item => item.id === inspected.parentId)} source={inspected.source ?? manifest?.source}
    examples={structureExamples} onPickExample={selectMuscleExample}
    isolated={Boolean(isolated?.includes(inspected.id))} onPick={id => selectStructure(id, true)}
    onIsolate={() => {
      const next = isolated?.includes(inspected.id) ? undefined : [inspected.id]
      setIsolated(next)
      if (next) { reveal([inspected.layer]); cameraAction('focus') }
    }} onFocus={() => cameraAction('focus')} onClear={() => { clearInspection(); setDetailsOpen(false); cameraAction('reset') }}
  /> : current ? <ProblemDetails result={current} targetNames={locationNames} /> : null

  return <div className="app clinician-view">
    <a className="skip-link" href="#workspace">Skip to workspace</a>
    <header className="app-header">
      <div className="brand"><span className="brand-mark"><Activity size={21} strokeWidth={2.2} /></span>Clinical Twin</div>
    </header>

    {notice && <div className={`notice ${notice.error ? 'notice-error' : ''}`} role={notice.error ? 'alert' : 'status'}>
      <AlertCircle size={17} /><div>{notice.message}{Boolean(notice.details?.length) && <ul>{notice.details?.map((message, index) => <li key={index}>{message}</li>)}</ul>}</div>
      <button type="button" className="button icon" aria-label="Dismiss message" onClick={() => setNotice(undefined)}><X size={16} /></button>
    </div>}

    <main id="workspace" className="workspace">
      <aside className="problems-sidebar" aria-labelledby="problems-heading">
        <h1 id="problems-heading">{muscleView ? 'ICD-10-CM examples' : 'Problems'}</h1>
        {muscleView && <div className="muscle-examples">
          <ul className="problems-list">
            {muscleCodeExamples.map(example => <li key={example.problem.id}>
              <button type="button" aria-pressed={muscleExampleId === example.problem.id} onClick={() => selectMuscleExample(example.problem.id)}>
                <span><code>{example.code}</code><small>{example.title}</small></span><ChevronRight size={17} />
              </button>
            </li>)}
          </ul>
        </div>}
        {muscleView && showCaseProblems && <h2 className="case-problems-heading">Case problems</h2>}
        {showCaseProblems && <><div className="problem-filter">
          <label className="select-wrap"><select aria-label="Filter problems" value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">All problems</option><option value="mapped">Mapped anatomy</option><option value="other">Other problems</option>
          </select><ChevronDown size={15} /></label>
          <span aria-label={`${visibleProblems.length} problems`} className="problem-number">{visibleProblems.length}</span>
        </div>
        <ul className="problems-list">
          {visibleProblems.map(result => <li key={result.problem.id}>
            <button type="button" aria-pressed={current?.problem.id === result.problem.id} onClick={() => selectProblem(result.problem.id)}>
              <span><strong>{result.title}</strong><small>{codeSubtitle(result)}</small></span><ChevronRight size={17} />
            </button>
          </li>)}
        </ul>
        {visibleProblems.length === 0 && <p className="sidebar-empty">{resolved.length ? 'No problems match this filter.' : 'Add a list to see associated anatomy.'}</p>}</>}
        <details className="data-tools">
          <summary><Database size={16} /> Data tools <ChevronDown size={14} /></summary>
          <div className="input-actions">
            <button type="button" className="button" onClick={() => setShowPaste(true)}><ClipboardPaste size={17} /> Paste codes</button>
            <button type="button" className="button" disabled={importing} onClick={() => fileInput.current?.click()}><FileUp size={17} /> {importing ? 'Importing…' : 'Import FHIR'}</button>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={event => {
              const file = event.target.files?.item(0)
              event.target.value = ''
              if (file) void importFile(file)
            }} />
          </div>
        </details>
        <p className="sidebar-note">Use synthetic data in this workspace.</p>
      </aside>

      <AtlasPanel atlasLabel="Classic Atlas" model={model} body={body} study={study}
        activePreset={activePreset?.id} availableViews={availableStudies.map(item => item.id)} searchable={searchable} inspectedId={structureId} clinician layers={layers} opacity={opacity} markers={markers}
        joint={jointView} jointOptions={jointOptions} onJoint={selectJoint} ligamentCount={ligaments.length} ligamentsOnly={Boolean(jointView && ligamentsOnly)} onToggleLigaments={toggleLigaments}
        atlasSkeletonAvailable={Boolean(atlas?.atlasSkeleton)} atlasSkeleton={Boolean(alternateSkeleton)} onToggleAtlasSkeleton={toggleAtlasSkeleton}
        isolatedStructures={isolated ?? (jointView && ligamentsOnly ? ligamentIds : undefined)} associatedAnatomy={Boolean(current && !inspected)} request={camera} manifestError={manifestError || (Boolean(explicitPreset && atlas) && !study)} details={details}
        detailsOpen={detailsOpen && availableDetails} detailsAvailable={availableDetails}
        onShowDetails={() => setDetailsOpen(true)} onDismissDetails={() => setDetailsOpen(false)} onCamera={cameraAction} onBody={changeBody}
        onLayer={toggleLayer} onSystem={toggleSystem} onShowFullBody={showFullBody}
        onOpacity={setSkinOpacity} onPick={selectStructure} onExitStudy={exitStudy} onShowAnatomyView={showAnatomyView} onRetryManifest={() => { setManifestError(false); setManifestAttempt(value => value + 1) }}
        onToggleIsolation={() => {
          setIsolated(isolated ? undefined : markers.map(marker => marker.structure.id))
          if (!isolated) cameraAction('focus')
        }} />

    </main>

    <footer className="app-footer">
      <a href={jointView?.notice ?? (muscleView ? '/anatomy/muscle-body-NOTICE.txt' : activePreset?.id === BONE_STUDY_ID
        ? alternateSkeleton ? '/anatomy/joint-reference-NOTICE.txt' : '/anatomy/skeleton-NOTICE.txt' : '/anatomy/NOTICE.txt')} target="_blank" rel="noopener noreferrer">Anatomy sources and license</a>
      <span>Educational reference</span>
    </footer>
    {showPaste && <PasteDialog onClose={() => setShowPaste(false)} onSubmit={entries => {
      replaceProblems(entries)
      setShowPaste(false)
    }} />}
  </div>
}

function PasteDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (entries: ClinicalProblem[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return <dialog className="paste-dialog" ref={dialog} onCancel={event => { event.preventDefault(); onClose() }} aria-labelledby="paste-heading">
    <form onSubmit={event => {
      event.preventDefault()
      const entries = parseProblemLines(text)
      if (!entries.length) { setError('Enter at least one code or problem.'); return }
      if (entries.length > 200) { setError('Enter up to 200 problems at a time.'); return }
      onSubmit(entries)
    }}>
      <div className="popover-heading"><h2 id="paste-heading">Paste codes or problems</h2><button type="button" className="button icon" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
      <label htmlFor="pasted-problems">Enter one ICD-10-CM code or problem name per line.</label>
      <textarea id="pasted-problems" rows={7} maxLength={25_000} value={text} spellCheck={false} autoFocus
        placeholder={'M25.561\nAsthma\nN18.31'} onChange={event => { setError(undefined); setText(event.target.value) }} />
      {error && <p role="alert" className="dialog-error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary">Show problems</button></div>
    </form>
  </dialog>
}
