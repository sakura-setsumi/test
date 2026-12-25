import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync('app.js','utf8')
const size=runInNewContext(source.slice(source.indexOf('function targetSize'),source.indexOf('async function convertMedia'))+';targetSize')
for(const [w,h] of [[480,854],[1920,1080],[1080,1920],[720,1600],[6000,2400],[640,640]]){
  const low=size(w,h,true), ref=size(w,h,false)
  assert.equal(Math.min(low.width,low.height),480)
  assert.ok(ref.width>=700 && ref.width<=4553)
  console.log(w,h,low,ref)
}
