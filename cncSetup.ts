import {transformPoint,type Vec3} from './setupMath'
import type {SetupTransfer} from './setupTransfer'
import type {MachineProfile} from './cncCatalog'

export function fixtureBoxesAtStock(setup:Pick<SetupTransfer,'transform'|'keepOutVolumes'>):NonNullable<MachineProfile['fixture_envelope']>[] {
  const [x,y,z,w]=setup.transform.quaternionXYZW
  const inverse={translationMm:[0,0,0] as Vec3,quaternionXYZW:[-x,-y,-z,w] as [number,number,number,number]}
  return setup.keepOutVolumes.map(box=>{
    const points:Vec3[]=[]
    for(const x of [box.min[0],box.max[0]])for(const y of [box.min[1],box.max[1]])for(const z of [box.min[2],box.max[2]])
      points.push(transformPoint(inverse,[x,y,z].map((v,i)=>v-setup.transform.translationMm[i]) as Vec3))
    return {min:[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))) as Vec3,max:[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))) as Vec3}
  })
}
