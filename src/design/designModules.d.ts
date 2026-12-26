declare module 'occt-import-js' {
  const create:(options:{locateFile:(name:string)=>string})=>Promise<import('./designKernel').Kernel>
  export default create
}
