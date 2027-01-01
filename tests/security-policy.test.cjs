const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const pages=['index.html','hq.html','support.html','delete-account.html','warm-up.html','unlock/index.html','updates/index.html'];
function read(rel){return fs.readFileSync(path.join(root,rel),'utf8')}
function cspOf(html){return html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1]||''}

test('security policy matches the inline script',()=>{
  const html=read('index.html');
  const csp=cspOf(html);
  for(const m of html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g))
    assert.ok(csp.includes("'sha256-"+crypto.createHash('sha256').update(m[1]).digest('base64')+"'"),'update the script hash in the policy');
});

test('secondary pages carry matching CSP and referrer policy',()=>{
  for(const rel of pages){
    const html=read(rel);
    assert.match(html,/<meta name="referrer" content="no-referrer">/,rel+' missing no-referrer');
    const csp=cspOf(html);
    assert.ok(csp.includes("default-src 'none'"),rel+' missing CSP default-src');
    assert.ok(csp.includes("style-src 'unsafe-inline'"),rel+' missing CSP style-src');
    assert.ok(csp.includes("object-src 'none'"),rel+' missing CSP object-src');
    for(const m of html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g))
      assert.ok(csp.includes("'sha256-"+crypto.createHash('sha256').update(m[1]).digest('base64')+"'"),rel+' needs an updated script hash');
    if(!html.toLowerCase().includes('<script'))
      assert.ok(csp.includes("script-src 'none'"),rel+' should block scripts');
  }
  assert.doesNotMatch(read('warm-up.html'),/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/);
});
