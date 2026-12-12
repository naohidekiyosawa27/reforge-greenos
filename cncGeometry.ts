export type XY=[number,number]
export type Rect=readonly [number,number,number,number]
export type Stock={width:number;depth:number;height:number;cell:number}
export type FeatureKind='M01'|'M03'|'M04'|'M05'|'M09'|'M10'|'H02'|'H03'|'H05'|'H10'|'S02'
export type RecipeFeature={id:string;kind:FeatureKind;depth:number;after:string[];rect?:Rect;point?:XY;radius?:number}
export type Geometry={id:string;name:string;revision:number;stock:Stock|null;features:RecipeFeature[];status:'Implemented'|'Preview';
  sourceKind:'SYNTHETIC';materialId:'AL-DEMO';datum:'stock minimum corner';toleranceMm:null;fixtureRef:null;machine:'vertical-3'|'turning'|'indexed'|'5-axis'}
function solid(width:number,depth:number,height:number):Stock {
  return {width,depth,height,cell:1}
}
const linear=(id:string,kind:FeatureKind,rect:Rect,depth:number,after=['FACE']):RecipeFeature=>({id,kind,rect,depth,after})
const bore=(id:string,kind:FeatureKind,point:XY,depth:number,after=['FACE'],radius?:number):RecipeFeature=>({id,kind,point,depth,after,radius})
const face=(stock:Stock)=>linear('FACE','M01',[0,0,stock.width,stock.depth],1,[])
const meta={revision:1,sourceKind:'SYNTHETIC',materialId:'AL-DEMO',datum:'stock minimum corner',toleranceMm:null,fixtureRef:null,machine:'vertical-3'} as const
const preset=(id:string,name:string,stock:Stock,features:RecipeFeature[]):Geometry=>({...meta,id,name,stock,features:[face(stock),...features],status:'Implemented'})
const holes=(kind:'H02'|'H03',points:XY[],depth:number)=>points.map((p,i)=>bore('HOLE-'+(i+1),kind,p,depth))
const plateHoles:XY[]=[[17,17],[83,17],[17,53],[83,53]]
const previewNames=[
  'Edge chamfer plate','Blind hole array','Through hole array','Peck drilling plate','Countersunk plate','Reamed hole plate','Tapped hole plate','Helical bore',
  'Keyway block','Parallel slots','L-shaped pocket','U-shaped pocket','Polygonal pocket','Circular island pocket','Multi-pocket array','Open pocket with island',
  'Intersecting pocket and slot','Two-level cavity','Thin wall rib pocket','Bearing housing','Manifold blind bores','Cross-drilled manifold',
  'Mold cavity with fillets','Drafted mold with islands','Freeform saddle','Convex dome','Concave bowl','Wave surface','Curved channel','Turbine blade',
  'Impeller','Undercut cavity','Tapered shaft','Stepped shaft','Grooved shaft','Threaded shaft','Bushing bore','Flanged shaft','Rotary hole pattern','Indexed multi-face part',
]
export const geometryCatalog:Geometry[]=[
  preset('C01','Facing plate',solid(100,80,12),[]),
  preset('C02','Rectangular pocket',solid(100,80,20),[linear('POCKET','M03',[20,18,80,62],6)]),
  preset('C03','Circular pocket',solid(100,80,20),[bore('CIRCULAR','H10',[50,40],6,['FACE'],20)]),
  preset('C04','Slot plate',solid(120,70,18),[linear('SLOT','M04',[30,29,90,41],5)]),
  preset('C05','Four-hole plate',solid(100,70,15),holes('H02',plateHoles,11)),
  preset('C06','Stepped block',solid(110,70,25),[linear('STEP','M05',[12,0,98,32],6)]),
  preset('C07','Multi-feature block',solid(150,100,30),[
    linear('POCKET-A','M03',[19,24,66,63],7),bore('HOLE-A1','H02',[21,80],16,['POCKET-A']),
    linear('POCKET-B','M03',[88,33,134,73],7),bore('HOLE-B1','H03',[128,17],16,['POCKET-B']),
    bore('HOLE-A2','H02',[42,80],16,['POCKET-A']),bore('HOLE-B2','H03',[126,89],16,['POCKET-B']),
    linear('EDGE','M09',[12,0,138,0],2.5,['FACE']),
  ]),
  preset('C08','Counterbore flange',solid(100,100,20),[
    bore('PILOT','H02',[50,50],18),bore('COUNTERBORE','H05',[50,50],5,['PILOT'],7),
  ]),
  preset('C09','Taper cavity',solid(100,80,25),[linear('DRAFT','M10',[23,19,77,61],11)]),
  preset('C10','Curved surface',solid(120,80,25),[linear('SURFACE','S02',[0,0,120,80],6)]),
  ...previewNames.map((name,i):Geometry=>{
    const n=i+11
    return {...meta,id:'C'+n,name,stock:null,features:[],status:'Preview',
      machine:n>=43&&n<=48?'turning':n===32||n>=49?'indexed':n===40||n===41?'5-axis':'vertical-3'}
  }),
]

/** Keep the previous shareable demo jobs and their precedence. */
export const legacyGeometry=[
  preset('DEMO-01','Twin pocket plate',{width:120,depth:80,height:18,cell:2},[
    linear('POCKET-A','M03',[12,14,49,42],6),bore('HOLE-A','H02',[21,64],12,['POCKET-A']),
    linear('POCKET-B','M03',[66,30,106,63],6),bore('HOLE-B','H02',[100,13],12,['POCKET-B']),
  ]),
  preset('DEMO-02','Offset pocket plate',{width:120,depth:80,height:18,cell:2},[
    linear('POCKET-A','M03',[12,28,54,66],6),bore('HOLE-A','H02',[21,14],12,['POCKET-A']),
    linear('POCKET-B','M03',[65,13,102,43],6),bore('HOLE-B','H02',[100,64],12,['POCKET-B']),
  ]),
  preset('DEMO-03','Setup Studio matching panel',solid(160,100,12),[
    linear('POCKET','M03',[20,20,75,65],6),bore('HOLE-A','H02',[95,65],9),bore('HOLE-B','H02',[130,65],9),
  ]),
]
export const runnableGeometry=[...legacyGeometry,...geometryCatalog.filter(g=>g.status==='Implemented')]
