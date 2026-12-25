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
let duration = 10
for (const seconds of [5,10,15,30]) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = seconds + ' 秒'
  button.classList.toggle('active', seconds === duration)
  button.onclick = () => {
    duration = seconds
    document.querySelector('#times .active').classList.remove('active')
    button.classList.add('active')
  }
  el('times').append(button)
}
function addImages(list) {
  for (const file of list) {
    if (files.length >= 12) return report('最多添加 12 张图片')
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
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
function updateCount(){ el('count').textContent = files.length + ' / 12' }
el('pick').onclick = () => el('images').click()
el('images').onchange = e => { addImages(e.target.files); e.target.value = '' }
el('pick').ondragover = e => e.preventDefault()
el('pick').ondrop = e => { e.preventDefault(); addImages(e.dataTransfer.files) }
for (const [id, input] of [['clip','ref'],['song','music']]) {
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
  if (!files.length) return report('请至少上传一张图片')
  const prompt = el('prompt').value.trim()
  if (!prompt) return report('请填写画面提示词')
  if (!ready) return report('素材已就绪。模型尚未接入，文件仅保留在本页。')
  const form = new FormData()
  files.forEach(file => form.append('images',file))
  for (const [name,id] of [['referenceVideo','ref'],['music','music']]) {
    if (el(id).files.length) form.append(name,el(id).files[0])
  }
  form.append('prompt',prompt)
  form.append('duration',duration)
  el('go').disabled = true
  report('正在提交…')
  try {
    const job = await request(api,{method:'POST',body:form})
    const url = api + '/' + encodeURIComponent(job.id)
    for (let i=0;i<300;i++) {
      const state = await request(url)
      if (state.status === 'failed') throw Error(state.message || '生成失败')
      if (state.status === 'completed') {
        el('empty').hidden = true
        el('output').src = url + '/download'
        el('output').hidden = false
        el('save').href = el('output').src
        el('save').removeAttribute('aria-disabled')
        return report('生成完成')
      }
      report(state.status === 'queued' ? '排队中…' : '正在生成…')
      await new Promise(resolve => setTimeout(resolve,3000))
    }
    report('等待超时，请检查任务状态')
  } catch(error) { report(error.message) }
  finally { el('go').disabled = false }
}

