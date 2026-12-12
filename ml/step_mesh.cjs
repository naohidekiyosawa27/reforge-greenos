const { readFileSync } = require('node:fs');
const loadOcct = require('occt-import-js');

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error('Expected a geometry-only STEP path');

  const occt = await loadOcct();
  const result = occt.ReadStepFile(readFileSync(path), {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.003,
    angularDeflection: 0.35,
  });
  if (!result.success || !result.meshes.length) {
    throw new Error('Open CASCADE could not tessellate the STEP model');
  }
  process.stdout.write(JSON.stringify(result.meshes.map((mesh) => ({
    vertices: mesh.attributes.position.array,
    triangles: mesh.index.array,
  }))));
}

main().catch((error) => {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
