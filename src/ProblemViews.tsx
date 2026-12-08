import { ChevronRight, Crosshair, ExternalLink, Layers3 } from 'lucide-react'
import { CODE_SYSTEMS, TERMINOLOGY_RELEASE } from './clinical/index.ts'
import type { ClinicalProblem, ConditionTime, ResolvedProblem } from './clinical/index.ts'
import type { AnatomySource, Structure } from './atlas/model.ts'
import { layerLabel } from './atlas/model.ts'
import { structureEducation } from './atlas/structureEducation.ts'
import { tissueLabel } from './atlas/structureSearch.ts'

const sourceNames: Record<ClinicalProblem['source'], string> = {
  demo: 'Synthetic example',
  manual: 'Pasted problem list',
  'fhir-file': 'FHIR R4 file',
  smart: 'SMART Health IT sandbox',
}

function describeSystem(system?: string) {
  if (system === CODE_SYSTEMS.snomed) return 'SNOMED CT'
  if (system === CODE_SYSTEMS.icd10cm || system?.includes('icd10CM') || system?.endsWith('/icd-10-cm') || system === 'urn:oid:2.16.840.1.113883.6.90') return 'ICD-10-CM'
  return system ?? 'Code system unspecified'
}

function displayStatus(status: string | undefined) {
  return status?.replaceAll('-', ' ')
}

function dateLabel(value?: string) {
  if (!value) return undefined
  const calendarDate = /^\d{4}-\d{2}-\d{2}$/.test(value)
  if (!calendarDate) return value
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.valueOf())) return value
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
}

function timeLabel(time?: ConditionTime): string | undefined {
  if (!time) return undefined
  switch (time.kind) {
    case 'dateTime': return dateLabel(time.value)
    case 'string': return time.value
    case 'age': return [time.value.comparator, time.value.value, time.value.unit ?? time.value.code].filter(value => value !== undefined).join(' ')
    case 'period': return [dateLabel(time.value.start), dateLabel(time.value.end)].filter(Boolean).join(' – ')
    case 'range': return [time.value.low, time.value.high].flatMap(value => value ? [[value.value, value.unit ?? value.code].filter(part => part !== undefined).join(' ')] : []).join(' – ')
  }
}

export function EducationLink({ url, children }: { url: string; children?: string }) {
  return <a className="education-link" href={url} target="_blank" rel="noopener noreferrer">{children ?? 'Learn more'} <ExternalLink size={14} aria-hidden="true" /></a>
}

export function ProblemDetails({ result, targetNames }: {
  result: ResolvedProblem; targetNames: string[]
}) {
  const problem = result.problem
  const bodySites = problem.bodySites.flatMap(site => [site.text, ...site.codings.map(coding => coding.display ?? coding.code)]).filter(Boolean)
  const categories = (problem.categories ?? []).flatMap(category => [category.text, ...category.codings.map(coding => coding.display ?? displayStatus(coding.code))]).filter(Boolean)
  const statuses = [displayStatus(problem.clinicalStatus), displayStatus(problem.verificationStatus)].filter(Boolean)
  const dates = [
    { label: 'Recorded', value: dateLabel(problem.recordedDate) },
    { label: 'Onset', value: timeLabel(problem.onset) },
    { label: 'Abatement', value: timeLabel(problem.abatement) },
  ].filter(item => item.value)

  return <>
    <h3>{result.title}</h3>
    {result.code && <p className="detail-meta"><code>{result.code}</code>{result.codeDisplay}</p>}
    <section className="detail-section">
      <h4>Associated anatomy</h4>
      <p>{result.visualStatus === 'mapped' && targetNames.length === 0 ? 'This structure is unavailable on the selected model.' : result.visualMessage}</p>
      {targetNames.length > 0 && <div className="region-tags">{targetNames.map(name => <span key={name}>{name}</span>)}</div>}
    </section>
    <section className="detail-section">
      <h4>Patient explanation</h4>
      <p>{result.explanation ?? 'A plain-language explanation is unavailable for this problem.'}</p>
      {result.educationUrl && <EducationLink url={result.educationUrl} />}
    </section>
    <section className="detail-section">
      <h4>Source</h4>
      <p>{sourceNames[problem.source]}</p>
      {statuses.length > 0 && <p className="capitalize">{statuses.join(' · ')}</p>}
      {categories.length > 0 && <p>{[...new Set(categories)].join(' · ')}</p>}
      {bodySites.length > 0 && <p>Recorded body sites include {[...new Set(bodySites)].join(', ')}.</p>}
      {dates.length > 0 && <dl className="readout-dates">{dates.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {problem.codings.length > 0 && <ul className="coding-list">{problem.codings.map((coding, index) => <li key={`${coding.system}-${coding.code}-${index}`}>
        <strong>{describeSystem(coding.system)}</strong> <code>{coding.code}</code>{coding.version && <span> · {coding.version}</span>}
        {coding.display && <span className="coding-display">{coding.display}</span>}
      </li>)}</ul>}
      {problem.source === 'demo' && <a className="education-link" href={TERMINOLOGY_RELEASE.sourceUrl} target="_blank" rel="noopener noreferrer">{TERMINOLOGY_RELEASE.label} <ExternalLink size={14} /></a>}
    </section>
  </>
}

export function StructureDetails({ structure, children, parent, source, examples, isolated, onIsolate, onFocus, onPick, onPickExample, onClear }: {
  structure: Structure
  children: Structure[]
  parent?: Structure
  source?: AnatomySource
  examples: ResolvedProblem[]
  isolated: boolean
  onIsolate: () => void
  onFocus: () => void
  onPick: (id: string) => void
  onPickExample: (id: string) => void
  onClear: () => void
}) {
  const education = structureEducation(structure)
  return <>
    {parent && <button className="text-button structure-parent" type="button" onClick={() => onPick(parent.id)}>{parent.label}</button>}
    <h3>{structure.label}</h3>
    <p className="muted structure-system">{[tissueLabel(structure), layerLabel(structure.layer)].filter(Boolean).join(' · ')}</p>
    <div className="structure-actions">
      <button className="button" type="button" onClick={onFocus}><Crosshair size={16} /> Focus</button>
      <button className="button" type="button" aria-pressed={isolated} onClick={onIsolate}><Layers3 size={16} /> {isolated ? 'Show context' : 'Isolate'}</button>
      <button className="text-button" type="button" onClick={onClear}>Clear selection</button>
    </div>
    {education && <section className="detail-section"><h4>What it does</h4><p>{education.text}</p>
      {education.url && <EducationLink url={education.url}>Anatomy reference</EducationLink>}
    </section>}
    {examples.length > 0 && <section className="detail-section">
      <h4>ICD-10-CM examples</h4>
      <ul className="structure-list compact">{examples.map(example => <li key={example.problem.id}>
        <button type="button" onClick={() => onPickExample(example.problem.id)}><span><code>{example.code}</code> {example.title}</span><ChevronRight size={15} /></button>
      </li>)}</ul>
    </section>}
    {children.length > 0 && <section className="detail-section">
      <h4>Substructures</h4>
      <ul className="structure-list compact">{children.map(child => <li key={child.id}>
        <button type="button" onClick={() => onPick(child.id)}><span>{child.label}</span><ChevronRight size={15} /></button>
      </li>)}</ul>
    </section>}
    {structure.concept && <section className="detail-section"><h4>Atlas identifier</h4><p><code>{structure.concept}</code></p></section>}
    {source && <section className="detail-section"><h4>3D model source</h4><p>{source.name} · {source.release} · {source.license}</p>
      {source.note && <p>{source.note}</p>}
      <EducationLink url={source.url}>Source and attribution</EducationLink>
    </section>}
  </>
}
