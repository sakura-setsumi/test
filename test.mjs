import worker from "./worker.ts"
import assert from "node:assert/strict"
const origin = "https://test.fengsy.cyou"
for (const [method,path,status,action] of [
  ["GET","health",200],["POST","videos",501,"create"],
  ["GET","videos/abc",501,"status"],["GET","videos/abc/download",501,"download"],
  ["GET","videos",405],["OPTIONS","videos",204],["GET","other",404]
]) {
  const response = worker.fetch(new Request(origin+"/api/"+path,{method}))
  assert.equal(response.status,status)
  assert.equal(response.headers.get("Access-Control-Allow-Origin"),origin)
  if(action) assert.equal((await response.json()).action,action)
  if(path==="health") assert.equal((await response.json()).modelReady,false)
  console.log(method,path,status)
}
