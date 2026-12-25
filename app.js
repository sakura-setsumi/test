const base = "https://test-api.fengsy.cyou/api"
const api = base + "/videos"
let ready = false
async function checkService() {
  const label = document.getElementById("connection")
  try {
    const data = await request(base + "/health", {signal:AbortSignal.timeout(8000)})
    if (data.service !== "framelab") throw Error()
    ready = data.modelReady === true
    label.textContent = ready ? "工作台 · 可生成" : "接口已连接 · 模型未接入"
  } catch {
    label.textContent = "接口未连接 · 本地预览"
  }
}
checkService()
const el = id => document.getElementById(id)
const report = text => el('status').textContent = text
const files = []
for(let i=3;i<=20;i++) el('times').add(new Option(i+' 秒',i,false,i===5))
function addImages(list) {
  for (const file of list) {
    if (files.length >= 10) return report('最多添加 10 张图片')
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      report('已跳过不支持的图片格式')
      continue
    }
    files.push(file)
    const tile = document.createElement('button')
    tile.type = 'button'
    tile.title = '移除 ' + file.name
    const img = new Image()
    img.src = URL.createObjectURL(file)
    const close = document.createElement('em')
    close.textContent = '×'
    tile.append(img, close)
    tile.onclick = () => {
      URL.revokeObjectURL(img.src)
      files.splice(files.indexOf(file),1)
      tile.remove()
      updateCount()
    }
    el('thumbs').append(tile)
    updateCount()
  }
}
function updateCount(){ el('count').textContent = files.length + ' / 10' }
el('pick').onclick = () => el('images').click()
el('images').onchange = e => { addImages(e.target.files); e.target.value = '' }
el('pick').ondragover = e => e.preventDefault()
el('pick').ondrop = e => { e.preventDefault(); addImages(e.dataTransfer.files) }
for (const [id, input] of [['clip','ref']]) {
  const button = el(id), picker = el(input), label = button.textContent
  button.onclick = () => {
    if (!picker.files.length) return picker.click()
    picker.value = ''
    button.textContent = label
  }
  picker.onchange = () => button.textContent = picker.files.length ? '× ' + picker.files[0].name : label
}
async function request(url, options) {
  const response = await fetch(url,options)
  const data = await response.json()
  if (!response.ok) throw Error(data.message || '请求失败')
  return data
}
el('editor').onsubmit = async event => {
  event.preventDefault()

  const prompt = el('prompt').value.trim()
  if (!prompt) return report('请填写画面提示词')
  if(!ready) await checkService()
  if(!ready) return report('服务暂不可用，未提交素材')
  const video = el('ref').files[0]
  if(files.reduce((n,f)=>n+f.size,video?.size||0)>25000000) return report('素材合计不能超过 25 MB')
  const duration = el('times').value
  const headers = {'X-Studio':el('pass').value.trim()}
  if(!confirm('确认向 ToAPIs 提交 '+duration+' 秒的付费生成任务？')) return
  const form = new FormData()
  files.forEach(file => form.append('images',file))
  if(video) {
    form.append('referenceVideo',video)
    form.append('sound',el('sound').checked)
  }
  form.append('prompt',prompt)
  form.append('duration',duration)
  el('go').disabled = true
  report('正在提交…')
  try {
    const job = await request(api,{method:'POST',body:form,headers})
    const url = api + '/' + encodeURIComponent(job.id)
    for (let i=0;i<300;i++) {
      const state = await request(url,{headers})
      if (state.status === 'failed') throw Error(state.message || '生成失败')
      if (state.status === 'completed') {
        el('empty').hidden = true
        el('output').src = state.url
        el('output').hidden = false
        el('save').href = state.url
        el('save').onclick = async e => {
          e.preventDefault()
          try {
            report('正在下载…')
            const res = await fetch(url+'/download',{headers})
            if(!res.ok) throw Error()
            const link = document.createElement('a')
            link.href = URL.createObjectURL(await res.blob())
            link.download = 'FrameLab.mp4'
            link.click()
            setTimeout(()=>URL.revokeObjectURL(link.href),60000)
            report('已发起下载')
          } catch { report('下载失败，可在预览视频上右键另存为') }
        }
        el('save').removeAttribute('aria-disabled')
        return report('生成完成')
      }
      report((state.status === 'queued' ? '排队中…' : '正在生成…')+' 任务 '+job.id)
      await new Promise(resolve => setTimeout(resolve,3000))
    }
    report('等待超时，请检查任务状态')
  } catch(error) { report(error.message) }
  finally { el('go').disabled = false }
}

