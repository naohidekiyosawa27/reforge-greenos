import {defineConfig} from 'vite'
import headers from './hosting-headers.json'

export default defineConfig({base:'./',esbuild:{jsx:'automatic'},preview:{headers},
  build:{rollupOptions:{output:{assetFileNames:asset=>asset.names.includes('eng.traineddata.gz')
    ?'assets/ocr/eng.traineddata.gz':'assets/[name]-[hash][extname]'}}}})
