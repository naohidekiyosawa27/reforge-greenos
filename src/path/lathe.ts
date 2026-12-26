import type {Op, P} from './engine'

// [Axial Z, radial X] in millimetres. X is a radius throughout this demo.
type ProfilePoint = [z:number, radius:number]
type Difficulty = 'Easy' | 'Intermediate' | 'Complex'
type TurningDefinition = {
 name:string
 difficulty:Difficulty
 sections:ProfilePoint[][]
}
const definitions: TurningDefinition[] = [
 {name:'Straight pin',difficulty:'Easy',sections:[
  [[-65,19],[-21,19]],[[-21,19],[25,19]],[[25,19],[65,19]],
 ]},
 {name:'Chamfered collar',difficulty:'Easy',sections:[
  [[-43,20],[-39,26]],[[-39,26],[36,26]],[[36,26],[43,19]],
 ]},
 {name:'Stepped shaft',difficulty:'Intermediate',sections:[
  [[-66,27],[-33,27],[-31,22]],[[-31,22],[1,22],[4,17]],[[4,17],[34,17],[37,12]],[[37,12],[65,12]],
 ]},
 {name:'Tapered spindle',difficulty:'Intermediate',sections:[
  [[-66,28],[-43,28]],[[-43,28],[16,15]],[[16,15],[41,15],[45,11]],[[45,11],[65,11]],
 ]},
 {name:'Grooved hydraulic spool',difficulty:'Complex',sections:[
  [[-68,24],[-54,24],[-51,15]],[[-51,15],[-37,15],[-34,25],[-21,25]],
  [[-21,25],[-18,14],[18,14],[21,25]],[[21,25],[34,25],[37,15],[51,15]],
  [[51,15],[54,24],[64,24],[68,20]],
 ]},
 {name:'Radiused shoulder mandrel',difficulty:'Complex',sections:[
  [[-68,24],[-50,24],[-46,23],[-43,20],[-40,16]],
  [[-40,16],[-30,16],[-25,17],[-21,21],[-18,28],[-14,31]],
  [[-14,31],[7,31],[11,29],[16,23],[21,19]],
  [[21,19],[31,18],[40,16],[48,13],[57,12],[67,12]],
 ]},
]

export const latheRecipes = definitions.map(({name,difficulty,sections},index) => {
 const profile = sections.flatMap((section,i) => i===0 ? section : section.slice(1))
 const operations: Op[] = sections.map((section,i) => ({
  id:i+1,points:section.map(([z,radius]):P=>[z,0,radius+.35]),
 }))
 // Independent finishing bands. Deliberately alternate ends for the baseline.
 const ops = operations.map((_,i) => operations[i%2===0 ? i/2 : operations.length-1-(i-1)/2])
 return {
  id:'LAT-0'+(index+1), name, difficulty, profile, ops,
  home:[72,0,Math.max(...profile.map(([,r])=>r))+14] as P,
  scale:.86, solids:[],
 }
})
