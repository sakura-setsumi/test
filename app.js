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
    tile.title = '引用 ' + file.name
    const img = new Image()
    img.src = URL.createObjectURL(file)
    const close = document.createElement('em')
    close.textContent = '×'
    tile.append(img, close, document.createElement("small"))
    tile.onclick = event => {
      const index = [...el('thumbs').children].indexOf(tile)+1
      if(event.target!==close) return insertImage(index)
      const field = el('prompt')
      field.value = field.value.replace(/@image_(\d+)/g,(tag,n)=>+n===index?'':+n>index?'@image_'+(n-1):tag)
      el('mentions').hidden = true
      URL.revokeObjectURL(img.src)
      files.splice(files.indexOf(file),1)
      tile.remove()
      updateCount()
    }
    el('thumbs').append(tile)
    updateCount()
  }
}
function updateCount(){
  el('thumbs').querySelectorAll('small').forEach((label,i)=>label.textContent='@image_'+(i+1))
 el('count').textContent = files.length + ' / 10' }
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
  const data = await response.json().catch(()=>{throw Error('服务返回异常 HTTP '+response.status)})
  if (!response.ok) throw Error(data.message || '请求失败')
  return data
}
const uploaded = new WeakMap()
function sendFile(file,kind,label,headers) {
  const cached = uploaded.get(file)
  if(cached && cached.until>Date.now() && cached.owner===headers['X-Studio']) return Promise.resolve(cached.url)
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest()
    xhr.open('POST',base+'/uploads/'+kind)
    xhr.setRequestHeader('X-Studio',headers['X-Studio'])
    xhr.timeout=600000
    xhr.responseType='json'
    xhr.upload.onprogress=e=>{
      if(e.lengthComputable) report(label+' · 上传 '+Math.floor(e.loaded/e.total*100)+'%')
    }
    xhr.upload.onload=()=>report(label+' · 等待 ToAPIs 确认')
    xhr.onload=()=>{
      const url=xhr.response?.url
      if(xhr.status!==200 || !url) return reject(Error(xhr.response?.message || label+'上传失败 HTTP '+xhr.status))
      uploaded.set(file,{url,owner:headers['X-Studio'],until:Date.now()+600000})
      resolve(url)
    }
    xhr.onerror=xhr.ontimeout=()=>reject(Error(label+'网络中断或超时'))
    const data=new FormData()
    data.append('file',file,'asset.'+file.name.split('.').pop())
    xhr.send(data)
  })
}
el('editor').onsubmit = async event => {
  event.preventDefault()

  const prompt = el('prompt').value.trim()
  if([...prompt.matchAll(/@image_(\d+)/g)].some(m=>+m[1]<1 || +m[1]>files.length)) return report('提示词引用了不存在的图片')
  if (!prompt) return report('请填写画面提示词')
  if(!ready) await checkService()
  if(!ready) return report('服务暂不可用，未提交素材')
  const video = el('ref').files[0]
  if(files.reduce((n,f)=>n+f.size,video?.size||0)>25000000) return report('素材合计不能超过 25 MB')
  const compact=video && video.size>3000000 && el('compact').checked && !el('sound').checked
  const duration = el('times').value
  const headers = {'X-Studio':el('pass').value.trim()}
  if(!confirm('确认向 ToAPIs 提交 '+duration+' 秒的付费生成任务？')) return
  const form = new FormData()
  const selected=[...files]
  form.append('sound',el('sound').checked)
  form.append('prompt',prompt)
  form.append('duration',duration)
  el('go').disabled = true
  let phase='上传素材'
  let job
  try {
    const clip=compact?await compressVideo(video):video
    for(const [i,file] of selected.entries()) {
      form.append('imageUrl',await sendFile(file,'images','图片 '+(i+1)+'/'+selected.length,headers))
    }
    if(clip) form.append('videoUrl',await sendFile(clip,'videos','参考视频',headers))
    phase='创建任务'
    report('素材已就绪，正在创建任务…')
    job = await request(api,{method:'POST',body:form,headers})
    phase='查询任务'
    report('已提交任务 '+job.id)
    let failures=0
    const url = api + '/' + encodeURIComponent(job.id)
    for (let i=0;i<300;i++) {
      let state
      try {
        state = await request(url,{headers})
        failures=0
      } catch(e) {
        if(++failures>3) throw e
        report('任务 '+job.id+' 查询中断，正在重新查询…')
        await new Promise(resolve=>setTimeout(resolve,4000))
        continue
      }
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
    report('等待超时，任务 '+job.id)
  } catch(error) {
    const tip=job?' · 任务 '+job.id:phase==='上传素材'?' · 尚未创建任务，可重试':' · 请先核对 ToAPIs 任务日志'
    report(phase+'：'+error.message+tip)
  }
  finally { el('go').disabled = false }
}


const field = el('prompt')
const menu = el('mentions')
function insertImage(index) {
  const end = field.selectionEnd
  const start = field.selectionStart
  const at = field.value.slice(0,start).match(/@(?:image_?\d*)?$/)?.[0] || ''
  field.setRangeText('@image_'+index+' ',start-at.length,end,'end')
  menu.hidden = true
  field.focus()
}
function showImages() {
  menu.hidden = !field.value.slice(0,field.selectionStart).endsWith('@')
  if(menu.hidden) return
  menu.replaceChildren()
  if(!files.length) menu.textContent = '请先添加图片'
  el('thumbs').querySelectorAll('img').forEach((img,i)=>{
    const button = document.createElement('button')
    button.type = 'button'
    button.append(img.cloneNode(), '@image_'+(i+1))
    button.onclick = ()=>insertImage(i+1)
    menu.append(button)
  })
}
field.oninput = field.onclick = showImages
field.onkeydown = e=>{
  if(menu.hidden) return
  if(e.key==='Escape') menu.hidden=true
  if(e.key==='Enter' && files.length && !e.isComposing) {
    e.preventDefault()
    insertImage(1)
  }
}
document.addEventListener('click',e=>{
  if(e.target!==field && !menu.contains(e.target)) menu.hidden=true
})

async function manage(body) {
  const headers={'X-Studio':el('pass').value.trim(),'Content-Type':'application/json'}
  const endpoint=base+'/invites'
  el('notice').textContent=''
  el('issue').disabled=true
  try {
    if(body) {
      const result=await request(endpoint,{method:'POST',headers,body:JSON.stringify(body)})
      el('issued').hidden=!result.invite
      el('token').value=result.invite||''
      if(result.invite) el('person').value=''
    }
    const {items}=await request(endpoint,{headers})
    el('people').replaceChildren()
    el('notice').textContent='有效访问码 '+items.length+' 个'
    for(const {name,id} of items) {
      const row=document.createElement('div')
      row.className='row'
      const stop=document.createElement('button')
      stop.textContent='停用'
      stop.onclick=()=>{if(confirm('停用 '+name+' 的访问码？')) manage({revoke:id})}
      row.append(name+' · '+id.slice(0,6),stop)
      el('people').append(row)
    }
  } catch(e) {el('notice').textContent=e.message}
  finally {el('issue').disabled=false}
}
el('load').onclick=()=>manage()
el('issue').onclick=()=>manage({name:el('person').value})
el('copy').onclick=async()=>{
  try {
    await navigator.clipboard.writeText('https://test.fengsy.cyou/\n访问码：'+el('token').value)
    el('notice').textContent='已复制网址和访问码'
  } catch { el('token').select() }
}
el('pass').oninput=()=>{
  el('issued').hidden=true
  el('token').value=''
  el('people').replaceChildren()
  el('notice').textContent=''
}

const compressed=new WeakMap()
async function compressVideo(file) {
  if(compressed.has(file)) return compressed.get(file)
  const mime='video/mp4;codecs=avc1.42E01F'
  if(!window.MediaRecorder?.isTypeSupported(mime) || !HTMLCanvasElement.prototype.captureStream)
    throw Error('此浏览器无法编码 MP4，请关闭本地压缩或使用新版 Chrome')
  const player=document.createElement('video')
  player.muted=true
  player.playsInline=true
  const url=URL.createObjectURL(file)
  let stream,recorder,frame,timer
  try {
    report('正在本地压缩，请保持页面在前台…')
    await new Promise((resolve,reject)=>{
      player.onloadeddata=resolve
      player.onerror=()=>reject(Error('浏览器无法读取视频，请关闭本地压缩或转为 H.264'))
      player.src=url
    })
    if(player.duration<3 || player.duration>20.1) throw Error('参考视频时长需为 3–20 秒')
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,1280/Math.max(player.videoWidth,player.videoHeight))
    canvas.width=2*Math.round(player.videoWidth*scale/2)
    canvas.height=2*Math.round(player.videoHeight*scale/2)
    const ctx=canvas.getContext('2d')
    stream=canvas.captureStream(24)
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1600000})
    const chunks=[]
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('压缩失败，请保持页面在前台或关闭压缩'))
      timer=setTimeout(fail,45000)
      recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data)}
      recorder.onerror=player.onerror=fail
      recorder.onstop=resolve
      player.onended=()=>{if(recorder.state==='recording') recorder.stop()}
      function draw(){
        if(document.hidden) return fail()
        ctx.drawImage(player,0,0,canvas.width,canvas.height)
        report('本地压缩 '+Math.round(player.currentTime/player.duration*100)+'%')
        if(!player.ended) frame=requestAnimationFrame(draw)
      }
      recorder.start()
      draw()
      player.play().catch(fail)
    })
    const out=new File(chunks,'reference.mp4',{type:'video/mp4'})
    if(!out.size) throw Error('压缩结果为空，请关闭压缩后重试')
    const result=out.size<file.size?out:file
    compressed.set(file,result)
    return result
  } finally {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    if(recorder?.state==='recording') recorder.stop()
    stream?.getTracks().forEach(track=>track.stop())
    player.pause()
    URL.revokeObjectURL(url)
  }
}
