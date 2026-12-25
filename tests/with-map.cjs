// Keep mobile navigation checks off the public site unless explicitly requested.
'use strict';
const {execFileSync,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {join}=require('node:path');

module.exports=async function withMap(check){
  if(process.env.CPMAP_URL)return check(process.env.CPMAP_URL);
  const cwd=join(__dirname,'..');
  execFileSync('python3',['tools/build.py'],{cwd,stdio:'inherit'});
  const server=spawn('python3',['-B','tests/serve.py'],{cwd,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:server.stdout});
  try{
    const {value}=await lines[Symbol.asyncIterator]().next();
    if(!value || !value.startsWith('http://127.0.0.1:'))throw Error('Local map did not start');
    await check(value.trim());
  }finally{
    lines.close();
    server.stdin.end();
  }
};
