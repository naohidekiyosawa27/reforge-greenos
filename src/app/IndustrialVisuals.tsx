import {useRef, useState} from 'react'
import {Download, Image, X} from 'lucide-react'
import type {Language} from './locale'
import {IndustrialMotion} from './IndustrialMotion'
import './industrial-visuals.css'

type Words = Record<Language, string>
const words = (en:string, ja:string, id:string):Words => ({en, ja, id})

export const industrialScenes = {
  milling: {
    name:words('CNC milling','CNC フライス加工','CNC Milling'),
    detail:words('Vertical spindle, collet, T-slot table and milling vise.','立形主軸、コレット、T溝テーブル、マシンバイス。','Spindle vertikal, collet, meja T-slot, dan ragum milling.'),
  },
  lathe: {
    name:words('CNC lathe','CNC 旋盤','CNC Bubut'),
    detail:words('Three-jaw chuck, stepped shaft, tool turret and indexable insert.','三つ爪チャック、段付き軸、タレット、スローアウェイチップ。','Chuck tiga rahang, poros bertingkat, turret, dan insert bubut.'),
  },
  laser: {
    name:words('Fiber laser','ファイバーレーザー','Laser Fiber'),
    detail:words('Gantry, focus head, sheet stock and replaceable slats in a cutaway view.','ガントリー、加工ヘッド、板材、交換式スラットを示すカットアウェイ。','Tampilan potongan yang menunjukkan gantry, kepala laser, pelat, dan slat yang dapat diganti.'),
  },
  welding: {
    name:words('Robot welding','ロボット溶接','Robot Welding'),
    detail:words('Articulated welding arm, torch, chassis rails and locating table.','多関節溶接アーム、トーチ、シャシーフレーム、位置決めテーブル。','Lengan robot, torch, rangka chassis, dan meja dengan titik pemosisian.'),
  },
  tools: {
    name:words('CNC tools','CNC 切削工具','Alat Potong CNC'),
    detail:words('End mill, twist drill, ball nose, tap, chamfer and indexable turning tools.','エンドミル、ツイストドリル、ボールエンドミル、タップ、面取り工具、旋削工具。','End mill, twist drill, ball nose, tap, alat chamfer, dan insert bubut.'),
  },
  fixtures: {
    name:words('Jigs and fixtures','ジグと治具','Jig dan Fixture'),
    detail:words('Hinged drill jig and bushings, toggle clamp, vise and locator stops.','ヒンジ式ドリルジグ、ブッシュ、トグルクランプ、バイス、位置決めストッパー。','Jig bor berengsel dengan drill bushing, toggle clamp, ragum, dan penahan posisi.'),
  },
  design: {
    name:words('Engine block','エンジンブロック','Blok Mesin'),
    detail:words('Cylinder bores, deck, bolt-hole pattern and cast ribs.','シリンダーボア、デッキ面、ボルト穴、鋳造リブ。','Bore silinder, permukaan deck, pola lubang baut, dan rusuk penguat cor.'),
  },
  circular: {
    name:words('Sheet remnant','板材の残材','Sisa Pelat'),
    detail:words('A sheet remnant and recovered blanks on a perforated worktable.','穴あき作業台の残材と回収したブランク材。','Sisa pelat dan blank yang bisa digunakan kembali di atas meja berlubang.'),
  },
  edge: {
    name:words('REFORGE Edge','REFORGE Edge','REFORGE Edge'),
    detail:words('Prototype CAD reference supplied for the REFORGE Edge enclosure and PCB.','REFORGE Edge の筐体と基板の試作 CAD 参考画像。','Referensi CAD prototipe casing dan PCB REFORGE Edge yang diberikan tim.'),
  },
}

export type IndustrialScene = keyof typeof industrialScenes
const scenes = Object.keys(industrialScenes) as IndustrialScene[]

let packedFiles:Record<string,string>|undefined
function assetSource(file:string) {
  if(!packedFiles){
    const offline=document.getElementById('industrial-visuals-data')?.textContent
    packedFiles=offline?JSON.parse(offline) as Record<string,string>:{}
  }
  return packedFiles[file]??`./industrial/${file}`
}

export function IndustrialVisuals({language, initial}:{language:Language; initial:IndustrialScene}) {
  const [active,setActive] = useState(initial)
  const [open,setOpen] = useState(false)
  const [motion,setMotion] = useState(true)
  const dialog = useRef<HTMLDialogElement>(null)
  const content = industrialScenes[active]
  const title = words('Manufacturing visuals','製造機器ビジュアル','Visual Manufaktur')[language]
  const close = words('Close visuals','画像を閉じる','Tutup visual')[language]
  const file = `${active}.${active==='edge'?'png':'jpg'}`
  const source = open ? assetSource(file) : ''
  return <>
    <button className="outline" type="button" onClick={()=>{
      setActive(initial)
      setOpen(true)
      dialog.current?.showModal()
    }}><Image size={15} aria-hidden/> {title}</button>
    <dialog ref={dialog} className="industrial-visuals" aria-label={title} onClose={()=>setOpen(false)}>
      <header className="iv-header">
        <h2>{title}</h2>
        <button className="outline" type="button" aria-label={close} onClick={()=>dialog.current?.close()}><X size={18} aria-hidden/></button>
      </header>
      {open&&<div className="iv-layout">
        <nav className="iv-picker" aria-label={title}>
          {scenes.map(scene=><button key={scene} type="button" aria-pressed={scene===active} onClick={()=>setActive(scene)}>{industrialScenes[scene].name[language]}</button>)}
        </nav>
        <figure className="iv-figure">
          <div className="iv-display-mode">
            <button type="button" className="compact" aria-pressed={motion} onClick={()=>setMotion(true)}>{words('Interactive 3D','インタラクティブ 3D','3D Interaktif')[language]}</button>
            <button type="button" className="compact" aria-pressed={!motion} onClick={()=>setMotion(false)}>{words('HD image','HD 画像','Gambar HD')[language]}</button>
          </div>
          {motion?<IndustrialMotion key={active} source={assetSource(`${active}.glb`)} name={content.name[language]} language={language}/>
            :<img src={source} alt={content.detail[language]} width={1920} height={1080}/>}
          <figcaption>
            <div><h3>{content.name[language]}</h3><p>{content.detail[language]}</p>
            <small>{motion
              ? (active==='edge'?words('Animated Rev B enclosure CAD','Rev B 筐体 CAD のアニメーション','Animasi CAD casing Rev B')
                :words('Illustrative Blender motion','Blender による参考動作','Gerak ilustrasi Blender'))[language]
              : (active==='edge'?words('Prototype CAD reference','試作 CAD 参考画像','Referensi CAD prototipe')
                :words('Illustrative Blender model · 1920 × 1080','Blender 参考モデル · 1920 × 1080','Model ilustrasi Blender · 1920 × 1080'))[language]}</small></div>
            <a href={source} className="outline" download={`REFORGE-${file}`}><Download size={15} aria-hidden/> {words('Save image','画像を保存','Simpan gambar')[language]}</a>
          </figcaption>
        </figure>
      </div>}
    </dialog>
  </>
}
