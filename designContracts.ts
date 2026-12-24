export type Vec3=[number,number,number]
export type Box={min:Vec3;max:Vec3}
export type LengthUnit='mm'|'in'
export type InputKind='pdf'|'dxf'|'step'|'stl'
export type Bounds2=[number,number,number,number]
export type EvidenceMethod='vector'|'raster-model'|'ocr'|'dxf-text'|'manual'|'cad-kernel'|'synthetic-recipe'
export interface SourceFile {
  id:string;sha256:string;name:string;type:InputKind;originalUnits:string|null;outputUnits:'mm'|null
  revision:string|null;partNumber:string|null;importerVersion:string;pageCount:number|null;warnings:string[]
  transform:{scaleToMm:number|null;axis:'XYZ right-handed';translationMm:Vec3}
}
export interface Annotation {
  id:string;sourceId:string;page:number;box:Bounds2;raw:string;method:EvidenceMethod;
  type:'vector text'|'OCR text'|'manual selection'|'DXF text'|'GD&T frame'|'datum symbol';confidence:null;viewId:string|null;layer?:string
}
export interface CADFace {id:string;first:number;last:number;instanceId:string;bounds:Box}
export interface CADMesh {id:string;name:string;positions:Float32Array;indices:Uint32Array;faces:CADFace[]}
export interface Component {id:string;name:string;meshIds:string[];children:Component[];transform:null}
export interface StepDatumBinding {
  label:string;faceIds:string[];stepFaces:string[]
  status:'matched'|'ambiguous'|'unsupported'
  viewDirection?:Vec3
}
export type StepToleranceSegment={
  entity:string;kind:'position'|'flatness'|'perpendicularity'|'parallelism';
  mm:number;zone:'diameter'|'plain';datums:string[];modifier:'MMC'|null
}
export type StepToleranceControl={
  id:string;segments:StepToleranceSegment[];stepFaces:string[];faceIds:string[]
}
export interface CADModel {kind:'tessellated B-rep'|'triangle mesh';meshes:CADMesh[];bounds:Box;hierarchy:Component|null;
  pmi:{graphic:'unavailable';semantic:'unsupported'|'datum-face-subset'|'tolerance-face-subset';detectedTokens:number;
    datums?:StepDatumBinding[];tolerances?:StepToleranceControl[]};
  stepAlpha?:StepAlphaReview;topologyValidation:'unavailable'|'tested fixture'}
export type StepAlphaReview={
  modelId:string;modelSha256:string;threshold:number;scorePolicyId:string;inputFrame:string;
  status:'scored'|'unsupported'|'unavailable';detail?:string;
  faces:{stepEntity:number;faceId:string;label:string|null;score:number;rawScore:number}[]
}
export type FeatureType='through-hole'|'blind-hole'|'bore-wall'|'pocket'|'slot'|'datum-candidate'|'chamfer'|'shaft-od'|'tapered-cavity'|'weld-seam'|'unknown'
export interface Feature {
  id:string;label:string;type:FeatureType;faceIds:string[];instanceId:string|null;
  sizeMm:number|null;depthMm:number|null;axis:Vec3|null;centerMm:Vec3|null;
  seamMm?:[Vec3,Vec3]
  datumLabel?:string
  access:'top'|'unverified';method:EvidenceMethod;note:string
}
export type RequirementKind='diameter'|'width'|'depth'|'size'|'position'|'flatness'|'runout'|'perpendicularity'|'parallelism'|'surface-profile'|'weld'|'angle'|'note'|'unsupported-fcf'
export interface Requirement {
  id:string;source:Annotation|null;description:string;kind:RequirementKind;unit:LengthUnit|'deg'|null;
  nominal:number|null;minus:number|null;plus:number|null;tolerance:number|null;
  standardEdition:string|null;datumRefs:string[];modifier:'MMC'|null;critical:boolean;
  featureIds:string[];linkMethod:'manual'|'verified-fixture'|'suggested'|null;linkReview:'pending'|'confirmed';
  confidence:null;reviewState:'pending'|'approved';reviewer:string|null;reviewedAt:string|null
  compositeSegment?:{id:string;row:number;total:number}
}
export type Process='cnc'|'laser'|'weld'
export type Authority='drawing'|'model'|'customer-contract'
export interface DesignProject {
  schemaVersion:1;projectId:string;version:number;sourceKind:'synthetic'|'user';
  drawing:SourceFile|null;cad:SourceFile|null;authority:Authority|null;standardEdition:string|null;process:Process;
  requirements:Requirement[];features:Feature[];
  audit:{time:string;event:string;version:number}[];wpsRef:string|null
}
export interface ApprovedSnapshot {
  schemaVersion:1;id:string;projectId:string;version:number;sourceKind:DesignProject['sourceKind'];
  reviewer:string;approvedAt:string;authority:Authority;standardEdition:string;sources:SourceFile[];
  features:Feature[];requirements:Requirement[];process:Process;wpsRef:string|null;stock:Box|null
}
export interface PlanOperation {
  id:string;featureId:string;capability:string;operationId:string|null;toolId:string|null;
  requires:string[];requirementIds:string[];inspection:string;feedMmMin:null;spindleRpm:null
}
export interface PlanInputs {
  machineProfile:string;fixture:string;mat:string;capabilityMm:number|null;evidence:string
}
export interface ProcessPlan {
  schemaVersion:1;snapshotId:string;state:'blocked'|'review-only';reasons:string[];operations:PlanOperation[];
  inputs:PlanInputs;units:'mm';machineProgram:null;energyKWh:null
}
export interface DesignHandoff {
  schemaVersion:1;snapshot:ApprovedSnapshot;plan:ProcessPlan;stock:Box|null
}
