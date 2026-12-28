const localMode=document.documentElement.hasAttribute('data-local')
const base = localMode ? "/api" : "https://test-api.fengsy.cyou/api"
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
async function enter(){
  let session
  {
    try{session=await request(base+'/session')}
    catch{
      document.getElementById('connection').textContent='登录服务连接失败，请刷新'
      return
    }
  }
  document.querySelector('main').hidden=false
  const logout=document.createElement('button')
  logout.textContent='退出登录'
  logout.style.flex='none'
  logout.onclick=async()=>{
    try{
      await request(localMode?'/logout':base+'/logout',{method:'POST'})
      location.replace('/')
    }catch{alert('退出失败，请重试')}
  }
  document.querySelector('header').append(logout)
  setupNavigation(session)
  if(session.enabled) checkService()
  else{
    document.getElementById('connection').textContent='等待管理员开通生成权限'
    document.getElementById('go').disabled=true
    report('已登录，请联系管理员开通生成权限后刷新页面。')
  }
}
function addManagement(current){
  const panel=el('accounts')
  panel.innerHTML='<h2>账号管理</h2><small>管理员可管理全部账号和任务。生成视频的费用由当前服务承担。</small><p role="status"></p><div></div>'
  const list=panel.querySelector('div'),notice=panel.querySelector('p')
  const dialog=document.createElement('dialog')
  dialog.className='reset'
  dialog.innerHTML='<form><h2>重置密码</h2><p></p><label>新密码<input type="password" autocomplete="new-password" required minlength="8" maxlength="128" placeholder="8–128 个字符"></label><label>确认新密码<input type="password" autocomplete="new-password" required minlength="8" maxlength="128"></label><small>保存后，该账号将在所有设备上退出登录。</small><div class="row"><button type="button">取消</button><button class="active">保存新密码</button></div></form>'
  document.body.append(dialog)
  const form=dialog.querySelector('form')
  const [first,second]=form.querySelectorAll('input')
  const [cancel,submit]=form.querySelectorAll('button')
  cancel.onclick=()=>dialog.close()
  dialog.onclose=()=>form.reset()
  second.oninput=first.oninput=()=>second.setCustomValidity('')
  async function update(user,patch){
    await request(base+'/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:user.name,...patch})})
    if(user.name===current && patch.password) return signIn()
    if(user.name===current && patch.role) return location.reload()
    notice.textContent=user.name+(patch.password?' 的密码已重置，旧会话已失效':' 的权限已更新')
    await refresh()
  }
  function reset(user){
    dialog.querySelector('p').textContent='账号 · '+user.name
    form.onsubmit=async e=>{
      e.preventDefault()
      if(first.value!==second.value){
        second.setCustomValidity('两次密码输入不一致')
        return second.reportValidity()
      }
      submit.disabled=cancel.disabled=true
      try{await update(user,{password:first.value});dialog.close()}
      catch(err){alert(err.message)}
      finally{submit.disabled=cancel.disabled=false}
    }
    dialog.showModal()
  }
  async function refresh(){
    list.textContent='加载中…'
    try{
      const {users}=await request(base+'/users')
      const admins=users.filter(u=>u.role==='admin').length
      list.replaceChildren()
      for(const user of users){
        const admin=user.role==='admin'
        const row=document.createElement('div')
        row.innerHTML='<div class="row"><strong></strong><b></b></div><div class="controls"></div>'
        row.querySelector('strong').textContent=user.name+(user.name===current?'（我）':'')
        row.querySelector('b').textContent=admin?'管理员':user.enabled?'普通用户 · 已开通':'普通用户 · 未开通'
        function button(text,fn){
          const btn=document.createElement('button')
          btn.textContent=text
          btn.onclick=async()=>{
            btn.disabled=true
            try{await fn()}catch(e){alert(e.message)}finally{btn.disabled=false}
          }
          row.lastChild.append(btn)
          return btn
        }
        if(!admin) button(user.enabled?'停用生成':'开通生成',()=>update(user,{enabled:!user.enabled}))
        const change=button(admin?'设为普通用户':'设为管理员',()=>{
          const message=admin?'降为普通用户？该账号将失去管理权限，恢复原有生成权限。':'设为管理员？该账号将可以管理所有账号、重置密码和访问全部任务。'
          if(confirm('将「'+user.name+'」'+message)) return update(user,{role:admin?'user':'admin'})
        })
        if(admin && admins===1){
          change.disabled=true
          change.title='必须保留至少一位管理员'
          change.textContent='唯一管理员'
        }
        button('重置密码',()=>reset(user))
        list.append(row)
      }
    }catch(e){list.textContent=e.message}
  }
  return refresh
}

enter()
window.addEventListener('pageshow',event=>{if(event.persisted) location.reload()})
function signIn(){location.replace(localMode?'/':'/login.html')}
const el = id => document.getElementById(id)
const report = text => el('status').textContent = text
const files = []
const isMuse=()=>el('model').value==='muse-video-2'
const maxImages=()=>isMuse()?20:10
function changeModel(){
  const muse=isMuse()
  const times=el('times')
  const from=muse?4:3, to=muse?30:20
  const duration=Math.max(from,Math.min(to,Number(times.value)||5))
  times.replaceChildren()
  for(let i=from;i<=to;i++) times.add(new Option(i+' 秒',i,false,i===duration))
  el('soundOption').hidden=muse
  el('videoHint').textContent='MP4 / MOV · '+(muse?'最长 30 秒':'3–20 秒')+' · 素材合计 ≤ 25 MB'
  el('modelNote').textContent=muse?'4–30 秒 · 参考视频的输入时长也会计费。@ 引用会自动转换为 Muse 格式。':'3–20 秒 · 支持保留参考视频原声'
  updateCount()
}
el('model').onchange=changeModel
changeModel()
function addImages(list) {
  for (const file of list) {
    if (files.length >= maxImages()) return report('最多添加 '+maxImages()+' 张图片')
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
    img.alt = file.name
    bindImagePreview(img,()=>insertImage([...el('thumbs').children].indexOf(tile)+1))
    const close = document.createElement('em')
    close.textContent = '×'
    tile.append(img, close, document.createElement("small"))
    tile.onclick = event => {
      if(event.target===img) return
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
 el('count').textContent = files.length + ' / '+maxImages() }
el('pick').onclick = () => el('images').click()
el('images').onchange = e => { addImages(e.target.files); e.target.value = '' }
el('pick').ondragover = e => e.preventDefault()
el('pick').ondrop = e => { e.preventDefault(); addImages(e.dataTransfer.files) }
for (const [id, input] of [['clip','ref']]) {
  const button = el(id), picker = el(input), label = button.textContent
  button.onclick = () => {
    if (!picker.files.length) return picker.click()
    picker.value = ''
    el('mentionVideo').hidden=true
    field.value=field.value.replace(/@video_1(?!\d)/g,'')
    el('sound').checked=false
    menu.hidden=true
    button.textContent = label
  }
  picker.onchange = () => {
    el('mentionVideo').hidden=!picker.files.length
    button.textContent=picker.files.length?'× '+picker.files[0].name:label
  }
  el('mentionVideo').onclick=()=>insertMention('@video_1')
}
async function request(url, options) {
  const response = await fetch(url,{...options,credentials:'include'})
  if(response.status===401) signIn()
  const data = await response.json().catch(()=>{throw Error('服务返回异常 HTTP '+response.status)})
  if (!response.ok) throw Error(data.message || '请求失败')
  return data
}
const uploaded = new WeakMap()
function sendFile(file,kind,label) {
  const cached = uploaded.get(file)
  if(cached && cached.until>Date.now()) return Promise.resolve(cached.url)
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest()
    xhr.open('POST',base+'/uploads/'+kind)
    xhr.withCredentials=true
    xhr.timeout=600000
    xhr.responseType='json'
    xhr.upload.onprogress=e=>{
      if(e.lengthComputable) report(label+' · 上传 '+Math.floor(e.loaded/e.total*100)+'%')
    }
    xhr.upload.onload=()=>report(label+' · 等待 ToAPIs 确认')
    xhr.onload=()=>{
      if(xhr.status===401) signIn()
      const url=xhr.response?.url
      if(xhr.status!==200 || !url) return reject(Error(xhr.response?.message || label+'上传失败 HTTP '+xhr.status))
      uploaded.set(file,{url,until:Date.now()+600000})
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
  if([...prompt.matchAll(/@video_(\d+)/g)].some(m=>!video || m[1]!=='1')) return report('请先添加参考视频并使用 @video_1')
  if(files.reduce((n,f)=>n+f.size,video?.size||0)>25000000) return report('素材合计不能超过 25 MB')
  const compact=video && video.size>3000000 && el('compact').checked
  const muse=isMuse()
  if(files.length>maxImages()) return report('当前模型最多支持 '+maxImages()+' 张图片，请移除多余图片')
  const duration = el('times').value
  if(!confirm('确认使用 '+el('model').selectedOptions[0].text+' 提交 '+duration+' 秒的付费生成任务？')) return
  const form = new FormData()
  const selected=[...files]
  form.append('model',el('model').value)
  if(!muse) form.append('sound',el('sound').checked)
  form.append('prompt',prompt)
  form.append('duration',duration)
  el('go').disabled = true
  let phase='上传素材'
  let job
  try {
    const clip=video?await convertMedia(video,compact,muse):null
    if(clip && clip.size>25000000) throw Error("调整尺寸后超过 25 MB")
    for(const [i,file] of selected.entries()) {
      form.append('imageUrl',await sendFile(file,'images','图片 '+(i+1)+'/'+selected.length))
    }
    if(clip) form.append('videoUrl',await sendFile(clip,'videos','参考视频'))
    phase='创建任务'
    report('素材已就绪，正在创建任务…')
    job = await request(api,{method:'POST',body:form})
    phase='查询任务'
    report('已提交任务 '+job.id)
    let failures=0
    const url = api + '/' + encodeURIComponent(job.id)
    for (let i=0;i<300;i++) {
      let state
      try {
        state = await request(url)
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
            const res = await fetch(url+'/download',{credentials:'include'})
            if(res.status===401) signIn()
            if(!res.ok) throw Error()
            const link = document.createElement('a')
            const blob=await res.blob()
            link.href = URL.createObjectURL(blob)
            link.download = 'FrameLab-720p.mp4'
            link.click()
            setTimeout(()=>URL.revokeObjectURL(link.href),60000)
            report('已发起下载')
          } catch(err) { report('下载失败，请重试。'+err.message) }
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
function insertImage(index) { insertMention('@image_'+index) }
function insertMention(tag) {
  const end = field.selectionEnd
  const start = field.selectionStart
  const at = field.value.slice(0,start).match(/@(?:image_?\d*)?$/)?.[0] || ''
  field.setRangeText(tag+' ',start-at.length,end,'end')
  menu.hidden = true
  field.focus()
}
function showMentions() {
  menu.hidden = !field.value.slice(0,field.selectionStart).endsWith('@')
  if(menu.hidden) return
  menu.replaceChildren()
  const clip=el('ref').files[0]
  if(!files.length && !clip) menu.textContent = '请先添加图片或参考视频'
  if(clip) {
    const button=document.createElement('button')
    button.type='button'
    button.title=clip.name
    button.textContent='▶ @video_1'
    button.onclick=()=>insertMention('@video_1')
    menu.append(button)
  }
  el('thumbs').querySelectorAll('img').forEach((img,i)=>{
    const button = document.createElement('button')
    button.type = 'button'
    const thumb=img.cloneNode()
    bindImagePreview(thumb,()=>insertImage(i+1))
    button.append(thumb, '@image_'+(i+1))
    button.onclick = e=>{if(e.target!==thumb) insertImage(i+1)}
    menu.append(button)
  })
}
field.oninput = field.onclick = showMentions
field.onkeydown = e=>{
  if(menu.hidden) return
  if(e.key==='Escape') menu.hidden=true
  if(e.key==='Enter' && menu.firstElementChild && !e.isComposing) {
    e.preventDefault()
    menu.firstElementChild.click()
  }
}
document.addEventListener('click',e=>{
  if(e.target!==field && !menu.contains(e.target)) menu.hidden=true
})

const compressed=new WeakMap()
function targetSize(w,h) {
  const scale=Math.max(720/w,Math.min(1,1280/Math.max(w,h)))
  const even=n=>Math.max(2,Math.round(n*scale/2)*2)
  return {width:even(w),height:even(h)}
}
async function convertMedia(file,compact=false,muse=false) {
  if(compressed.get(file)?.compact===compact && compressed.get(file).muse===muse) return compressed.get(file).file
  const m=await import('./media.mjs')
  const input=new m.Input({formats:m.ALL_FORMATS,source:new m.BlobSource(file)})
  try {
    const track=await input.getPrimaryVideoTrack()
    if(!track) throw Error('无法读取视频轨道')
    const w=await track.getDisplayWidth(),h=await track.getDisplayHeight()
    const fix=!muse && (w<700 || w>4553 || track.codedWidth<700 || track.codedWidth>4553)
    const seconds=await input.computeDuration()
    if(muse && seconds>30) throw Error('Muse 参考视频最长 30 秒')
    if(!muse && (seconds<3 || seconds>20.1)) throw Error('参考视频时长需为 3–20 秒')
    if(!compact && !fix) return file
    const size=targetSize(w,h)
    const target=new m.BufferTarget()
    const output=new m.Output({format:new m.Mp4OutputFormat(),target})
    const conversion=await m.Conversion.init({input,output,video:{
      ...size,fit:'contain',codec:'avc',bitrate:1800000,
      allowTransformationMetadata:false,forceTranscode:true
    }})
    if(!conversion.isValid || conversion.discardedTracks.length)
      throw Error('当前浏览器无法完整转换视频和音轨，请使用新版 Chrome')
    conversion.onProgress=p=>report('调整参考视频'+' · '+size.width+'×'+size.height+' · '+Math.round(p*100)+'%')
    await conversion.execute()
    if(!target.buffer?.byteLength) throw Error('转码结果为空')
    const out=new File([target.buffer],'video.mp4',{type:'video/mp4'})
    const result=fix || out.size<file.size?out:file
    compressed.set(file,{compact,muse,file:result})
    return result
  } finally { input.dispose() }
}

const libraryNames={portraits:'人像库',wigs:'假发库',scenes:'场景库'}
let currentLibrary='portraits'
const assetUrls=[]
function libraryRoute(hash=location.hash.slice(1)){
  if(hash==='resources') return 'portraits'
  return libraryNames[hash]?hash:''
}
async function assetBlob(id){
  const response=await fetch(base+'/assets/'+encodeURIComponent(id),{credentials:'include'})
  if(response.status===401) signIn()
  if(!response.ok) throw Error('图片读取失败')
  return response.blob()
}
let libraryLoad=0
function closePreview(){
  const dialog=el('preview')
  if(dialog?.open) dialog.close()
}
function bindImagePreview(img,select){
  img.draggable=false
  img.title=select?'单击引用，双击放大':'双击放大'
  let timer
  if(select) img.onclick=()=>{
    clearTimeout(timer)
    timer=setTimeout(()=>{if(img.isConnected) select()},350)
  }
  img.ondblclick=()=>{
    clearTimeout(timer)
    openPreview(img.src,img.alt)
  }
}
function openPreview(src,name){
  if(!src) return
  const dialog=el('preview')
  const img=dialog.querySelector('img')
  let scale=1,x=0,y=0,drag=null
  const render=()=>{
    img.style.transform=`translate(${x}px,${y}px) scale(${scale})`
  }
  img.onload=()=>{
    img.style.width=`min(94vw, ${92*img.naturalWidth/img.naturalHeight}vh)`
  }
  img.style.width=''
  render()
  img.src=src
  img.alt=name
  dialog.querySelector('p').textContent=name
  const zoomPreview=e=>{
    if(!dialog.open || !e.ctrlKey) return
    e.preventDefault()
    e.stopPropagation()
    const next=Math.min(10,Math.max(1,scale*Math.exp(-e.deltaY*(e.deltaMode?0.05:0.002))))
    const dx=e.clientX-dialog.clientWidth/2,dy=e.clientY-dialog.clientHeight/2
    x=next===1?0:dx+(x-dx)*next/scale
    y=next===1?0:dy+(y-dy)*next/scale
    scale=next
    render()
  }
  img.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary) return
    img.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY}
  }
  img.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return
    x+=e.clientX-drag.x
    y+=e.clientY-drag.y
    drag.x=e.clientX
    drag.y=e.clientY
    render()
  }
  img.onlostpointercapture=()=>{drag=null}
  dialog.showModal()
  // 在捕获阶段拦截整个预览层的浏览器缩放，包括图片外的遮罩。
  window.addEventListener('wheel',zoomPreview,{capture:true,passive:false})
  dialog.addEventListener('close',()=>{
    window.removeEventListener('wheel',zoomPreview,true)
  },{once:true})
}
async function showLibrary(kind){
  const load=++libraryLoad
  closePreview()
  if(currentLibrary!==kind) el('assetNote').textContent=''
  currentLibrary=kind
  const tabs=[...document.querySelectorAll('.tabs a')]
  for(const tab of tabs){
    if(tab.hash==='#'+kind) tab.setAttribute('aria-current','page')
    else tab.removeAttribute('aria-current')
  }
  document.querySelector('#resources .library').hidden=kind!=='scenes'
  const gallery=el('assets'), note=el('assetNote')
  for(const url of assetUrls) URL.revokeObjectURL(url)
  assetUrls.length=0
  gallery.replaceChildren()
  const hint=document.createElement('p')
  hint.textContent='正在读取'+libraryNames[kind]+'…'
  gallery.append(hint)
  try{
    const {assets}=await request(base+'/assets?library='+encodeURIComponent(kind))
    if(load!==libraryLoad) return
    gallery.replaceChildren()
    if(!assets.length){
      const empty=document.createElement('p')
      empty.textContent='暂无图片，点击上方上传到'+libraryNames[kind]+'。'
      gallery.append(empty)
    }
    for(const asset of assets){
      const card=document.createElement('figure')
      card.innerHTML='<img alt=""><figcaption><small></small><div class="controls"><button type="button">用于生成</button><button type="button">删除</button></div></figcaption>'
      const img=card.querySelector('img'), label=card.querySelector('small')
      const [use,remove]=card.querySelectorAll('button')
      label.textContent=asset.name
      img.alt=asset.name
      bindImagePreview(img)
      gallery.append(card)
      assetBlob(asset.id).then(blob=>{
        const url=URL.createObjectURL(blob)
        assetUrls.push(url)
        img.src=url
      }).catch(()=>{label.textContent=asset.name+' · 读取失败'})
      use.onclick=async()=>{
        use.disabled=true
        try{
          const blob=await assetBlob(asset.id)
          addImages([new File([blob],asset.name,{type:asset.mime||blob.type})])
          libraryNav('#generate')
        }catch(e){note.textContent=e.message}
        finally{use.disabled=false}
      }
      remove.onclick=async()=>{
        if(!confirm('从'+libraryNames[kind]+'删除「'+asset.name+'」？')) return
        remove.disabled=true
        try{
          await request(base+'/assets/'+encodeURIComponent(asset.id)+'/delete',{method:'POST'})
          note.textContent='已删除 '+asset.name
          await showLibrary(kind)
        }catch(e){note.textContent=e.message;remove.disabled=false}
      }
    }
  }catch(e){
    if(load!==libraryLoad) return
    gallery.replaceChildren()
    const fail=document.createElement('p')
    fail.textContent=e.message
    gallery.append(fail)
  }
}
function libraryImageType(file){
  if(file.type==='image/jpg' || file.type==='image/pjpeg') return 'image/jpeg'
  if(file.type==='image/x-png') return 'image/png'
  if(/^image\/(jpeg|png)$/.test(file.type)) return file.type
  if(/\.png$/i.test(file.name)) return 'image/png'
  if(/\.jpe?g$/i.test(file.name)) return 'image/jpeg'
  return file.type.startsWith('image/')?'image/jpeg':''
}
function canvasBlob(canvas,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片压缩失败')),'image/jpeg',quality))
}
async function prepareLibraryImage(file){
  const declared=libraryImageType(file)
  if(!declared) throw Error((file.name||'图片')+' 不是 JPG 或 PNG')
  if(file.size<=1500000 && /^image\/(jpeg|png)$/.test(file.type)) return file
  if(file.size<=1500000) return new File([file],file.name||('image.'+(declared==='image/png'?'png':'jpg')),{type:declared})
  let bitmap
  try{bitmap=await createImageBitmap(file)}
  catch{throw Error((file.name||'图片')+' 无法读取，请改用 JPG 或 PNG')}
  try{
    let width=bitmap.width, height=bitmap.height
    for(let step=0;step<6;step++){
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(width))
      canvas.height=Math.max(1,Math.round(height))
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
      for(const quality of [0.86,0.74,0.62,0.5]){
        const blob=await canvasBlob(canvas,quality)
        if(blob.size<=1500000) return new File([blob],(file.name||'image').replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'})
      }
      width*=0.75
      height*=0.75
    }
    throw Error((file.name||'图片')+' 压缩后仍超过 1.5 MB')
  }finally{bitmap.close()}
}
async function uploadLibrary(list){
  const note=el('assetNote')
  const files=[...list]
  if(!files.length) return
  let uploaded=0
  for(const [index,file] of files.entries()){
    try{
      note.textContent='正在处理 '+file.name+' · '+(index+1)+'/'+files.length
      const prepared=await prepareLibraryImage(file)
      note.textContent='正在上传 '+prepared.name+' · '+(index+1)+'/'+files.length
      const form=new FormData()
      form.append('library',currentLibrary)
      form.append('file',prepared,prepared.name)
      await request(base+'/assets',{method:'POST',body:form})
      uploaded++
    }catch(e){
      note.textContent=e.message
      if(uploaded) await showLibrary(currentLibrary)
      return
    }
  }
  note.textContent='已上传到'+libraryNames[currentLibrary]
  await showLibrary(currentLibrary)
}
let libraryNav=hash=>{location.hash=hash}
function setupNavigation(session){
  const refreshAccounts=session.admin?addManagement(session.name):null
  document.querySelector('nav a[href="#accounts"]').hidden=!session.admin
  const links=[...document.querySelectorAll('nav a:not([hidden])')]
  const tabs=[...document.querySelectorAll('.tabs a')]
  function display(){
    const library=libraryRoute()
    const hash=location.hash.slice(1)
    const page=library?'resources':links.find(a=>a.hash==='#'+hash)?.hash.slice(1)||'generate'
    el('resources').hidden=page!=='resources'
    el('generate').hidden=page!=='generate'
    el('tasks').hidden=page!=='tasks'
    el('accounts').hidden=page!=='accounts'
    for(const a of links){
      const current=library?a.hash==='#portraits':a.hash==='#'+page
      if(current) a.setAttribute('aria-current','page')
      else a.removeAttribute('aria-current')
    }
    document.querySelectorAll('main video').forEach(v=>v.pause())
    if(page==='accounts') refreshAccounts()
    if(page==='tasks') loadTasks()
    if(library) showLibrary(library)
  }
  function navigate(hash){
    if(location.hash!==hash) window.history.pushState(null,'',hash)
    display()
    window.scrollTo(0,0)
  }
  libraryNav=navigate
  for(const link of [...links,...tabs]) link.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return
    e.preventDefault()
    navigate(link.hash)
  }
  window.addEventListener('popstate',display)
  el('refreshTasks').onclick=loadTasks
  const preview=el('preview')
  preview.onclick=e=>{if(e.target===preview || e.target.tagName==='BUTTON') closePreview()}
  preview.querySelector('img').ondblclick=closePreview
  el('assetPick').onclick=()=>el('assetFile').click()
  el('assetFile').onchange=e=>{uploadLibrary(e.target.files);e.target.value=''}
  el('assetPick').ondragover=e=>e.preventDefault()
  el('assetPick').ondrop=e=>{e.preventDefault();uploadLibrary(e.dataTransfer.files)}
  display()
  for(const [title,prompt] of [
    ['海边日落','镜头贴近潮水缓缓前行，夕阳在湿沙上铺开橙色倒影，远处海鸟掠过浪尖。'],
    ['雨夜街角','夜雨中的街角，镜头沿着霓虹灯倒影向上抬起，透明雨伞从画面前方经过，车灯化成柔和光斑。'],
    ['山间晨雾','航拍镜头越过松林，云雾从山谷升起，第一束晨光照亮远处山脊。'],
    ['咖啡时光','特写咖啡缓缓落入白瓷杯，蒸汽在窗边的逆光中升起，焦点转向桌上的书页。'],
    ['产品展示','深灰背景，产品在圆形展台上缓慢旋转，一道柔光扫过边缘，镜头推近展示材质细节。'],
    ['微缩城市','移轴摄影俯瞰微缩街区，彩色电车驶过路口，路旁小树随风摇动，镜头平稳跟随。']
  ]){
    const card=document.createElement('button')
    card.innerHTML='<strong></strong><p></p><b>使用场景 →</b>'
    card.firstChild.textContent=title
    card.querySelector('p').textContent=prompt
    card.onclick=()=>{
      if(field.value.trim() && field.value!==prompt && !confirm('用这个场景替换当前提示词？')) return
      field.value=prompt
      field.dispatchEvent(new Event('input'))
      navigate('#generate')
    }
    document.querySelector('#resources .library').append(card)
  }
}
async function loadTasks(){
  const list=el('history')
  list.textContent='正在读取任务…'
  try{
    const {tasks}=await request(base+'/tasks')
    list.textContent=tasks.length?'':'暂无任务。生成视频后，任务会显示在这里。'
    for(const task of tasks){
      const row=document.createElement('article')
      row.innerHTML='<div class="row"><div><b></b><br><small></small></div><button>查询状态</button></div><p role="status"></p>'
      row.querySelector('b').textContent=task.owner
      row.querySelector('small').textContent=task.id
      const check=row.querySelector('button'),status=row.querySelector('p')
      check.onclick=async()=>{
        check.disabled=true
        status.textContent='查询中…'
        row.querySelector('video')?.remove()
        try{
          const state=await request(api+'/'+encodeURIComponent(task.id))
          status.textContent=({queued:'排队中',processing:'生成中',failed:'生成失败',completed:'已完成'})[state.status]||'状态未知'
          if(state.status==='completed'){
            const video=document.createElement('video')
            video.controls=true
            video.playsInline=true
            video.src=state.url
            row.append(video)
          }
        }catch(e){status.textContent=e.message}
        finally{check.disabled=false}
      }
      list.append(row)
    }
  }catch(e){list.textContent=e.message}
}
