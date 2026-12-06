// Node.js 22+ · Run in a private project directory.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const {createHash,randomBytes}=require('node:crypto')
const {execFileSync,spawn}=require('node:child_process')
const {pipeline}=require('node:stream/promises')
const assert=require('node:assert/strict')
const [mode,flag,version,name]=process.argv.slice(2)
const ff=process.env.FFMPEG||'ffmpeg',probe=process.env.FFPROBE||'ffprobe'
const base='base.webm',config='project.json',html='studio.html'
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f))
const hash=x=>createHash('sha256').update(x).digest('hex')
const stamp=f=>{let s=fs.statSync(f);return [s.size,s.mtimeMs,s.ctimeMs]}
const info=f=>JSON.parse(execFileSync(probe,['-v','error','-show_streams','-show_format','-of','json',path.resolve(f)]))
const run=args=>execFileSync(ff,['-v','error','-nostdin','-n',...args],{stdio:'inherit'})
const nonce=()=>randomBytes(16).toString('hex')
function prepare(){
  const cuts=json('cuts.json')
  assert(Array.isArray(cuts)&&cuts.length,'需要剪辑表')
  assert(!fs.existsSync(base)&&!fs.existsSync('timeline.json'),'请在新版本目录准备底片')
  const args=[],filters=[],pins=[],map=[]
  let frames=0
  cuts.forEach(({file,start,end},i)=>{
    assert(Number.isFinite(start)&&start>=0&&Number.isFinite(end)&&end>start)
    const data=info(file),n=Math.round((end-start)*30)
    assert(n>0&&start+n/30<=Number(data.format.duration)+.034,'源时间越界')
    args.push('-ss',String(start),'-i',path.resolve(file))
    filters.push('['+i+':v:0]fps=30,trim=end_frame='+n+',setpts=N/(30*TB),scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1[v'+i+']')
    filters.push('['+i+':a:0]aresample=48000:async=1:first_pts=0,atrim=end_sample='+n*1600+',asetpts=N/SR/TB,aformat=channel_layouts=stereo[a'+i+']')
    pins.push('[v'+i+'][a'+i+']')
    map.push({file,start,end:start+n/30,at:frames/30,frames:n})
    frames+=n
  })
  filters.push(pins.join('')+'concat=n='+cuts.length+':v=1:a=1[v][a]')
  const tmp=nonce()+'.webm'
  try{
    run([...args,'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-c:v','libvpx-vp9','-row-mt','1','-cpu-used','5','-crf','16','-b:v','0','-pix_fmt','yuv420p','-c:a','libopus','-b:a','192k',tmp])
    let count=execFileSync(probe,['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=nb_read_frames','-of','csv=p=0',tmp])
    assert(Number(count)===frames,'实际帧数与剪辑表不一致')
    fs.renameSync(tmp,base)
    fs.writeFileSync('timeline.json',JSON.stringify({frames,map,cuts:hash(read('cuts.json'))},null,2))
    if(!fs.existsSync(html))fs.copyFileSync(path.join(__dirname,'../assets',html),html)
    console.log('成片秒数',frames/30)
  }finally{fs.rmSync(tmp,{force:true})}
}
function check(p,frames){
  for(const k of ['brand','title','subtitle','identity','name','bio1','bio2'])assert(typeof p[k]==='string',k)
  assert(p.title.trim()&&p.name.trim()&&Number.isFinite(p.shade)&&p.shade>=0&&p.shade<=1)
  assert(p.fadeAt==null||(Number.isFinite(p.fadeAt)&&p.fadeAt>=0&&p.fadeAt<frames/30))
  for(const list of [p.captions,p.cards]){
    assert(Array.isArray(list))
    let last=0
    for(const {start,end,text,word,beat} of list){
      assert(Number.isFinite(start)&&Number.isFinite(end)&&start>=last&&end-start>=1/30-1e-8&&end<=frames/30+1e-8&&text.trim(),'检查字幕或卡片时间')
      if(word)assert(text.split(word).length===2&&!word.includes('\n')&&Number.isFinite(beat)&&beat>=start&&beat<end,'检查重点词和落点')
      last=end
    }
  }
}
function snapshot(){
  let timeline=json('timeline.json'),p=json(config)
  assert(hash(read('cuts.json'))===timeline.cuts,'剪点已改，请重建底片')
  check(p,timeline.frames)
  const rev=hash(JSON.stringify([p,timeline,read(html),stamp(base)]))
  return {p,timeline,rev}
}
function serve(){
  const prefix='/'+nonce()+'/',initial=hash(read(html)+JSON.stringify(stamp(base)))
  const server=http.createServer(async(req,res)=>{
    const host='127.0.0.1:'+server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Frame-Options','DENY')
    try{
      assert(req.headers.host===host&&req.url.startsWith(prefix))
      assert(initial===hash(read(html)+JSON.stringify(stamp(base))),'画面模板或底片变化，请重启预览')
      const route=req.url.slice(prefix.length)
      if(route==='config'&&req.method==='POST'){
        assert(req.headers.origin==='http://'+host)
        let chunks=[],size=0
        for await (const chunk of req){size+=chunk.length;assert(size<4e6);chunks.push(chunk)}
        const p=JSON.parse(Buffer.concat(chunks)),old=snapshot()
        if(old.rev!==req.headers['if-match'])return res.writeHead(409).end('版本冲突，请保留输入并核对新版本')
        check(p,old.timeline.frames)
        const tmp=nonce()+'.json'
        fs.writeFileSync(tmp,JSON.stringify(p,null,2));fs.renameSync(tmp,config)
        return res.end(snapshot().rev)
      }
      assert(req.method==='GET')
      if(route==='config')return res.end(JSON.stringify(snapshot()))
      if(!route)return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(read(html))
      assert(route===base)
      let size=fs.statSync(base).size,start=0,end=size-1,range=req.headers.range
      if(range){
        let m=/^bytes=(\d+)-(\d*)$/.exec(range)
        if(!m||Number(m[1])>=size)return res.writeHead(416).end()
        start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))
        assert(end>=start)
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
      }
      res.writeHead(range?206:200,{'Accept-Ranges':'bytes','Content-Type':'video/webm','Content-Length':end-start+1})
      await pipeline(fs.createReadStream(base,{start,end}),res)
    }catch(e){if(!res.headersSent)res.writeHead(400).end(e.message)}
  })
  snapshot()
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+prefix))
}
async function render(){
  const s=snapshot(),frames=s.timeline.frames
  assert(flag==='--approved'&&version===s.rev.slice(0,12),'缺少确认或版本过期')
  assert(name&&/^[\p{L}\p{N} _·-]+$/u.test(name)&&name.trim()===name,'请指定简短安全的片名')
  const dir=path.join('最终成片',name),file=name+'.mp4'
  assert(!fs.existsSync(dir),'已有同名成片，另选版本名')
  const browser=await require('playwright').chromium.launch({executablePath:process.env.XS_CHROME})
  let tmp
  try{
    const page=await browser.newPage()
    await page.setContent(read(html))
    await page.evaluate(async p=>{window.project=p;await document.fonts.ready},s.p)
    fs.mkdirSync('最终成片',{recursive:true});tmp=fs.mkdtempSync(path.join('最终成片','.xs-'))
    const out=path.join(tmp,file)
    const proc=spawn(ff,['-v','error','-i',base,'-f','image2pipe','-framerate','30','-vcodec','png','-i','pipe:0',
      '-filter_complex','[0:v]settb=1/30,setpts=N[b];[b][1:v]overlay=shortest=1:format=auto,format=yuv420p[v]',
      '-map','[v]','-map','0:a:0','-af','asetpts=PTS-STARTPTS','-t',String(frames/30),
      '-r','30','-c:v','libx264','-preset','fast','-crf','17','-c:a','aac','-b:a','192k','-movflags','+faststart',out],
      {stdio:['pipe','ignore','inherit']})
    const exit=new Promise(resolve=>{proc.on('error',resolve);proc.on('close',resolve)})
    async function* images(){
      for(let i=0;i<frames;i++)yield Buffer.from(await page.evaluate(n=>window.frame(window.project,n),i),'base64')
    }
    try{await pipeline(images(),proc.stdin)}catch(e){proc.kill();await exit;throw e}
    assert.equal(await exit,0)
    const {streams}=info(out),[v,a]=streams
    assert(v.codec_name==='h264'&&v.width===1080&&v.height===1920&&Number(v.nb_frames)===frames&&v.avg_frame_rate==='30/1')
    assert(a.codec_name==='aac'&&Math.abs(+a.duration-frames/30)<.05)
    run(['-xerror','-i',out,'-map','0:v','-map','0:a','-f','null','-'])
    assert.equal(snapshot().rev,s.rev,'导出期间工程变化')
    fs.writeFileSync(path.join(tmp,'定稿.json'),JSON.stringify({...s,streams},null,2))
    fs.copyFileSync(html,path.join(tmp,html))
    fs.renameSync(tmp,dir);tmp=null
    console.log(path.resolve(dir,file))
  }finally{await browser.close();if(tmp)fs.rmSync(tmp,{recursive:true,force:true})}
}
async function main(){
  if(mode==='prepare')prepare()
  else if(mode==='serve')serve()
  else if(mode==='render')await render()
  else if(mode==='status')console.log(JSON.stringify(snapshot(),null,2))
  else throw Error('prepare | serve | status | render --approved VERSION NAME')
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
