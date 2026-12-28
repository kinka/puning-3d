import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../web/',import.meta.url));
export function serve(port=0,prefix=''){
  const s=http.createServer(async(req,res)=>{
    if(!req.url.startsWith(prefix+'/'))return res.writeHead(404).end();
    const path=req.url.slice(prefix.length).split('?')[0];
    if(!/^\/[\w./-]*$/.test(path)||path.includes('..'))return res.writeHead(400).end();
    const name=path==='/'?'index.html':path;
    try {
      const buf=await readFile(root+name);
      const type={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json',webp:'image/webp',png:'image/png'}[name.split('.').pop()];
      res.writeHead(200,{'Content-Type':type||'application/octet-stream','Cache-Control':'no-cache'}).end(buf);
    }catch{res.writeHead(404).end()}
  });
  return new Promise(resolve=>s.listen(port,'127.0.0.1',()=>resolve(s)));
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=await serve(Number(process.argv[2]));
  console.log(`普宁三维图集 http://127.0.0.1:${server.address().port}/`);
}
