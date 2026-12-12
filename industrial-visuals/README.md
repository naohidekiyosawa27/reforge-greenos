# REFORGE manufacturing visuals

Open **Manufacturing visuals** in GreenOS. Choose **Interactive 3D** to orbit, zoom, play, pause or scrub through a scene. **HD image** shows the Blender still or supplied reference. Path Studio opens the active process first. Setup Studio opens workholding, CNC Studio opens cutting tools, Design Studio opens the cylinder block, Circular Materials opens sheet remnants, and Edge Telemetry opens the prototype enclosure.

The Blender scenes are editable originals in `blend/`. The eight JPEG files in `../public/industrial/` are 1920 × 1080, rendered with Cycles. Scene motion is authored in `*-motion.blend` and exported to GLB. The gallery labels the generic machines and motion as illustrations. Toolpath, crash, energy, and fixture calculations use the active job data. `edge.png` is the supplied prototype CAD reference from `ROURGE-film/public/media/edge-cad-reference.png`. The interactive Edge scene uses the existing Rev B enclosure CAD and animates the lid.

## Render again

Open a `.blend` file with Blender 4.3 or later and choose **Render → Render Image**. To regenerate all source scenes and JPEGs from the project root, run the command below in PowerShell. Add `-- milling laser` to render only those two scenes.

```powershell
& 'C:/Program Files/Blender Foundation/Blender 4.3/blender.exe' --background --factory-startup --python-exit-code 1 --python GreenOS-v02/industrial-visuals/render.py
& 'C:/Program Files/Blender Foundation/Blender 4.3/blender.exe' --background --factory-startup --python-exit-code 1 --python GreenOS-v02/industrial-visuals/animate.py
```

## Visual and engineering references

- Vertical spindle, table and enclosure proportions. [Haas VF-2](https://www.haascnc.com/machines/vertical-mills/vf-series/models/small/vf-2.html)
- Turning center, spindle chuck and tool turret. [Haas ST-20](https://www.haascnc.com/machines/lathes/st/models/standard/st-20.html)
- Enclosed sheet-metal fiber laser with cutting area and exchange bed. [TRUMPF TruLaser 3000 series](https://www.trumpf.com/en_INT/products/machines-systems/2d-laser-cutting-machines/trulaser-3030-fiber-3040-fiber-3060-fiber-3080-fiber/)
- Articulated arc welding arm and torch routing. [FANUC ARC Mate](https://www.fanucamerica.com/products/series/arc-mate)
- Tool families and nomenclature. [FreeCAD CAM](https://github.com/FreeCAD/FreeCAD-documentation/blob/main/wiki/CAM_Workbench.md)
- Jig bushings, locators, and clamp linkage. [Carr Lane workholding](https://www.carrlane.com/engineering-resources/technical-information/manual-workholding) and [DESTACO 202](https://www.destaco.com/clamping/manual-clamping/hold-down-clamps/hold-down-clamps-202)

The references above guided original modeling. The app bundles original render assets and the user-provided Edge reference. The supplied IKDM CAD/CAM module and P. N. Rao textbook were consulted for engineering context and kept outside the training corpus.
