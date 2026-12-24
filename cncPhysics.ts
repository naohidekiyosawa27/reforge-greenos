export type Vec3=[number,number,number]
const positive=(n:number)=>Number.isFinite(n)&&n>0
export const lengthMm=(a:Vec3,b:Vec3)=>Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
export function taperHalfAngle(diameter:number,tip:number,length:number){
  if(![diameter,tip,length].every(positive))throw RangeError('Invalid taper dimensions')
  return Math.atan(Math.abs(diameter-tip)/(2*length))
}
export function taperDiameter(topDiameter:number,depth:number,halfAngle:number){
  const d=topDiameter-2*depth*Math.tan(halfAngle)
  if(!positive(d)||!Number.isFinite(depth)||depth<0||!Number.isFinite(halfAngle)||halfAngle<0||halfAngle>=Math.PI/2)throw RangeError('Invalid taper section')
  return d
}
export function drilling(diameter:number,depth:number,feedPerRev:number,rpm:number){
  if(![diameter,depth,feedPerRev,rpm].every(positive))throw RangeError('Invalid drilling parameters')
  const area=Math.PI*diameter**2/4
  return {volumeMm3:area*depth,seconds:60*depth/(feedPerRev*rpm),mrrMm3Min:area*feedPerRev*rpm}
}
export function helixPoint(center:Vec3,radius:number,pitch:number,angle:number):Vec3 {
  return [center[0]+radius*Math.cos(angle),center[1]+radius*Math.sin(angle),center[2]-pitch*angle/(2*Math.PI)]
}
export function helixLength(radius:number,sweep:number,deltaZ:number){
  if(!positive(radius)||!Number.isFinite(sweep)||!Number.isFinite(deltaZ))throw RangeError('Invalid arc')
  return Math.hypot(radius*sweep,deltaZ)
}
export function scallopHeight(radius:number,stepover:number){
  if(!positive(radius)||!Number.isFinite(stepover)||stepover<0||stepover>2*radius)throw RangeError('Invalid scallop inputs')
  return radius-Math.sqrt(radius**2-(stepover/2)**2)
}
export function energyKWh(powerKw:number|null,seconds:number){
  if(powerKw===null)return null
  if(!Number.isFinite(powerKw)||powerKw<0||!Number.isFinite(seconds)||seconds<0)throw RangeError('Invalid power interval')
  return powerKw*seconds/3600
}
export type TaylorAssumptions={exponent:number;constant:number;replacementIdr:number|null}
export function taylorWear(speedMMin:number,engagedSeconds:number,calibration:TaylorAssumptions|null) {
  if(!calibration || !positive(speedMMin)||!positive(calibration.exponent)||!positive(calibration.constant)||
    !Number.isFinite(engagedSeconds)||engagedSeconds<0)return null
  const lifeMinutes=(calibration.constant/speedMMin)**(1/calibration.exponent)
  const damage=engagedSeconds/60/lifeMinutes
  return positive(lifeMinutes)&&Number.isFinite(damage)?{lifeMinutes,damage,rulMinutes:null,
    costIdr:calibration.replacementIdr===null?null:calibration.replacementIdr*damage}:null
}
export function chipMassKg(volumeMm3:number,densityKgM3:number) {
  return volumeMm3*densityKgM3*1e-9
}

export type BatchAssumptions = {attempts:number;accepted:number|null;setupSeconds:number|null;setupEnergyKWh:number|null;
  reworkSeconds:number|null;reworkEnergyKWh:number|null;electricityIdrKWh:number|null;materialIdr:number|null;
  laborIdr:number|null;reworkIdr:number|null;setupIdr:number|null}
export function summarizeBatch(job:{time:number;energyKWh:number|null;toolingIdr:number|null},a:BatchAssumptions) {
  if(!Number.isSafeInteger(a.attempts)||a.attempts<1 ||
    a.accepted!==null&&(!Number.isSafeInteger(a.accepted)||a.accepted<0||a.accepted>a.attempts))return null
  const sum=(terms:(number|null)[])=>terms.every(v=>v!==null&&Number.isFinite(v)&&v>=0)?terms.reduce<number>((a,b)=>a+b!,0):null
  const timeSeconds=sum([job.time*a.attempts,a.setupSeconds,a.reworkSeconds])
  const energy=sum([job.energyKWh===null?null:job.energyKWh*a.attempts,a.setupEnergyKWh,a.reworkEnergyKWh])
  const electricity=energy===null||a.electricityIdrKWh===null?null:energy*a.electricityIdrKWh
  const costBreakdownIdr={electricity,tooling:job.toolingIdr===null?null:job.toolingIdr*a.attempts,
    material:a.materialIdr,labor:a.laborIdr,rework:a.reworkIdr,setup:a.setupIdr}
  return {timeSeconds,energyKWh:energy,secKWh:energy!==null&&a.accepted?energy/a.accepted:null,
    costIdr:sum(Object.values(costBreakdownIdr)),costBreakdownIdr}
}
