import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {studio} from './worker.ts'

const derive=promisify(scrypt)
const random=()=>randomBytes(32).toString('hex')
const digest=value=>createHash('sha256').update(value).digest('hex')
const db=new DatabaseSync(process.env.FRAMELAB_DB || 'framelab.sqlite')
db.exec(`CREATE TABLE IF NOT EXISTS account(id INTEGER PRIMARY KEY CHECK(id=1), name TEXT, salt TEXT, hash BLOB);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER);`)
db.exec(`CREATE TABLE IF NOT EXISTS members(name TEXT PRIMARY KEY,salt TEXT,hash BLOB,enabled INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS owners(id TEXT PRIMARY KEY,name TEXT);`)
if(!db.prepare('PRAGMA table_info(sessions)').all().some(c=>c.name==='member'))
  db.exec('ALTER TABLE sessions ADD COLUMN member TEXT')
const account=()=>db.prepare('SELECT * FROM account').get()
const env={TOAPIS_API_KEY:process.env.TOAPIS_API_KEY}
const port=Number(process.env.PORT || 8788)
const files=new Map([['/','index.html'],['/app.js','app.js'],['/media.mjs','media.mjs']])
let busy=false, attempts=[]
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  const send=(status,data)=>{
    res.writeHead(status,{'Content-Type':'application/json'})
    res.end(JSON.stringify(data))
  }
  try {
    const host=req.headers.host
    if(!['localhost:'+port,'127.0.0.1:'+port].includes(host)) return send(403,{})
    const origin='http://'+host
    if(req.method==='POST' && req.headers.origin!==origin) return send(403,{message:'请求来源无效'})
    const url=new URL(req.url,origin)
    const path=url.pathname
    const user=account()
    const token=digest(req.headers.cookie?.match(/(?:^|; *)fl_session=([a-f0-9]{64})(?:;|$)/)?.[1] || '')
    const logged=db.prepare('SELECT member FROM sessions WHERE token=? AND expires>?').get(token,Date.now())
    const cookie=(value,age)=>res.setHeader('Set-Cookie',`fl_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}`)
    if(path==='/logout' && req.method==='POST'){
      db.prepare('DELETE FROM sessions WHERE token=?').run(token)
      cookie('',0)
      return send(200,{})
    }
    const register=path==='/register'
    if((register || path==='/login') && req.method==='POST'){
      attempts=attempts.filter(t=>Date.now()-t<60000)
      if(busy || attempts.length>=10) return send(429,{message:'尝试过于频繁，请稍后重试'})
      if(!req.headers['content-type']?.startsWith('application/json')) return send(400,{})
      let data=''
      req.setEncoding('utf8')
      for await(const part of req){
        data+=part
        if(data.length>2048) return send(413,{message:'输入过长'})
      }
      let input
      try {input=JSON.parse(data)} catch {return send(400,{})}
      const name=typeof input?.name==='string'?input.name.trim():''
      const password=input?.password
      if(!name || name.length>40 || typeof password!=='string' || password.length<8 || password.length>128)
        return send(400,{message:'用户名为 1–40 个字符，密码为 8–128 个字符'})
      if(register && !user) return send(409,{message:'请先创建本地管理员'})
      const member=user && name!==user.name
      const existing=member?db.prepare('SELECT * FROM members WHERE name=?').get(name):user
      if(register && existing) return send(409,{message:'用户名已被使用'})
      if(!register && !!input.setup!==!user) return send(409,{message:'账号状态已变化，请刷新页面'})
      if(busy || attempts.length>=10) return send(429,{message:'请稍后重试'})
      busy=true
      try {
        attempts.push(Date.now())
        const salt=existing?.salt || random()
        const hash=await derive(password,salt,64,{N:131072,r:8,p:1,maxmem:256*1024*1024})
        if(register) db.prepare('INSERT INTO members(name,salt,hash) VALUES(?,?,?)').run(name,salt,hash)
        else if(!user) db.prepare('INSERT INTO account VALUES(1,?,?,?)').run(name,salt,hash)
        else if(!existing || !timingSafeEqual(hash,existing.hash))
          return send(401,{message:'用户名或密码错误'})
        attempts=[]
        const value=random()
        db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(),token)
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(value),Date.now()+86400000,member?name:null)
        cookie(value,86400)
        return send(200,{})
      } finally {busy=false}
    }
    if(path==='/' && !logged){
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.end(readFileSync('login.html','utf8').replace('<html ',user?'<html ':'<html data-setup ').replace('<h1>登录',user?'<h1>登录':'<h1>创建本地账号'))
    }
    if(!logged) return send(401,{message:'请刷新页面重新登录'})
    const admin=logged.member===null
    const enabled=admin || !!db.prepare('SELECT enabled FROM members WHERE name=?').get(logged.member)?.enabled
    if(path==='/api/session') return send(200,{name:logged.member??user.name,admin,enabled})
    if(path==='/api/users'){
      if(!admin) return send(403,{})
      if(req.method==='GET') return send(200,{users:db.prepare('SELECT name,enabled FROM members').all()})
      if(req.method!=='POST' || Number(req.headers['content-length']||Infinity)>1024) return send(400,{})
      let data=''
      req.setEncoding('utf8')
      for await(const chunk of req) data+=chunk
      let input
      try{input=JSON.parse(data)}catch{return send(400,{})}
      if(typeof input?.name!=='string' || typeof input.enabled!=='boolean') return send(400,{})
      db.prepare('UPDATE members SET enabled=? WHERE name=?').run(Number(input.enabled),input.name)
      return send(200,{})
    }
    if(files.has(path)){
      res.setHeader('Content-Type',path==='/'?'text/html; charset=utf-8':'text/javascript')
      const source=readFileSync(files.get(path),'utf8')
      return res.end(path==='/'?source.replace('<html ','<html data-local '):source)
    }
    if(!/^\/api\/(health|videos|uploads)(\/|$)/.test(path) || !['GET','POST'].includes(req.method))
      return send(404,{})
    if(path==='/api/health') return send(200,{service:'framelab',modelReady:!!env.TOAPIS_API_KEY})
    if(!enabled) return send(403,{message:'请联系管理员开通生成权限'})
    if(!env.TOAPIS_API_KEY) return send(503,{message:'服务尚未配置'})
    const headers=new Headers()
    for(const key of ['content-type','content-length']) if(req.headers[key]) headers.set(key,req.headers[key])
    const response=await studio(new Request(origin+path,{
      method:req.method,headers,body:req.method==='POST'?Readable.toWeb(req):undefined,duplex:'half'
    }),env,new Headers(),admin?undefined:async(id,save)=>save?
      db.prepare('INSERT OR REPLACE INTO owners VALUES(?,?)').run(id,logged.member):
      db.prepare('SELECT name FROM owners WHERE id=?').get(id)?.name===logged.member)
    res.writeHead(response.status,Object.fromEntries([...response.headers].filter(([k])=>!k.startsWith('access-control-'))))
    if(response.body) Readable.fromWeb(response.body).on('error',()=>res.destroy()).pipe(res)
    else res.end()
  } catch(err){
    console.error(err.message)
    if(!res.headersSent) send(500,{message:'本地服务异常'})
    else res.destroy()
  }
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
