const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
test('security policy matches the inline script',()=>{
  const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  for(const m of html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g))
    assert.ok(csp.includes("'sha256-"+crypto.createHash('sha256').update(m[1]).digest('base64')+"'"),'update the script hash in the policy');
});
