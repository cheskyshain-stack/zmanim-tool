import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {syncCongregationSource} from '../scripts/sync-congregation-source.mjs';
const temporary=fileURLToPath(new URL('../test-results/',import.meta.url));
test('release preparation uses exact main dependencies and preserves the TV service',async()=>{
  await mkdir(temporary,{recursive:true});const root=await mkdtemp(path.join(temporary,'source-sync-'));
  const source=path.join(root,'main'),target=path.join(root,'tv-release');
  try{
    for(const name of ['js','data','css','assets/fonts','scripts','vendor']){
      await mkdir(path.join(source,name),{recursive:true});await writeFile(path.join(source,name,'current.txt'),'canonical '+name);
      await mkdir(path.join(target,name),{recursive:true});await writeFile(path.join(target,name,'retired.txt'),'old copy');
    }
    await mkdir(path.join(target,'tv/src'),{recursive:true});await writeFile(path.join(target,'tv/src/worker.js'),'existing private TV service');
    const options={sourceCommit:'a'.repeat(40),tvCommit:'b'.repeat(40)};
    const first=await syncCongregationSource(source,target,options);
    assert.equal(await readFile(path.join(target,'js/current.txt'),'utf8'),'canonical js');
    await assert.rejects(stat(path.join(target,'js/retired.txt')),{code:'ENOENT'});
    assert.equal(await readFile(path.join(target,'tv/src/worker.js'),'utf8'),'existing private TV service');
    const generated=await readFile(path.join(target,'tv/src/schedule-revision.js'),'utf8');assert(generated.includes(first.sourceCommit)&&generated.includes(first.revision));
    const next=await syncCongregationSource(source,target,{...options,sourceCommit:'c'.repeat(40)});assert.notEqual(next.revision,first.revision);
    await assert.rejects(syncCongregationSource(target,target,options),/separate/);
    await assert.rejects(syncCongregationSource(source,target,{...options,sourceCommit:'main'}),/exact/);
  }finally{await rm(root,{recursive:true,force:true});}
});
