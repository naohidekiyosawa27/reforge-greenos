import registry from './design-datasets.json'
import type {ApprovedSnapshot,DesignProject,ProcessPlan} from './designContracts'
import {designVersion} from './designEngine'
export const designSources=registry.sources
export function approvalSummary(project:DesignProject,snapshot:ApprovedSnapshot|null,plan:ProcessPlan|null){
  return ['# Design Studio · engineering review', '', 'Project '+project.projectId+' · version '+project.version+' · '+designVersion,
    'Source kind '+project.sourceKind+' · Normalized length mm where known', '', '## Source files',
    ...[project.drawing,project.cad].filter(Boolean).flatMap(s=>[
      '- '+s!.type.toUpperCase()+' '+s!.name+' · '+(s!.partNumber??'part unknown')+' · revision '+(s!.revision??'unknown')+' · units '+(s!.originalUnits??'unknown'),
      '  SHA-256 '+s!.sha256, ...s!.warnings.map(note=>'  '+note),
    ]),'','## Review','- '+(snapshot?snapshot.id+' approved by '+snapshot.reviewer:'Snapshot pending'),
    '- Authority '+(project.authority??'unknown')+' · standard '+(project.standardEdition??'unknown'),
    ...project.requirements.map(r=>'- '+r.id+' · '+r.kind+' · '+r.reviewState+' · '+(r.featureIds.join(', ')||'unlinked')),
    '', '## Manufacturing plan','- '+(plan?.state??'Waiting for approved snapshot'),...(plan?.reasons.map(reason=>'- '+reason)??[]),
    ...(plan?.operations.map(o=>'- '+o.id+' · '+o.capability+' · '+o.inspection)??[]),
    '', '## Assumptions and scope',
    '- Model '+designVersion+' · B-rep previews use tessellated face groups. Uploaded feature dimensions require confirmation.',
    '- Machine, fixture, material and capability inputs are reviewer declarations. This report contains no measured result.',
    '- Feeds, spindle commands and validated controller instructions are outside the report scope.',
    '', '## Audit history',...project.audit.map(a=>'- '+a.time+' · v'+a.version+' · '+a.event)].join('\n')
}
