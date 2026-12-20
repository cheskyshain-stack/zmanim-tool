import {cp,rm,stat,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Copy canonical schedule dependencies into the ephemeral TV build checkout.
// TV storage, permissions, controls, configuration and workflows stay owned by tv/.
const shared = ['js','data','css','assets/fonts','scripts','vendor'];
export async function syncCongregationSource(source,target,{sourceCommit,tvCommit}={}) {
  source=path.resolve(source);target=path.resolve(target);
  if(source===target || shared.some(name=>source===path.join(target,name)||source.startsWith(path.join(target,name)+path.sep)))throw Error('Use a separate canonical source checkout.');
  const commit=directory=>execFileSync('git',['-C',directory,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  sourceCommit??=commit(source);tvCommit??=commit(target);
  if(![sourceCommit,tvCommit].every(value=>/^[a-f0-9]{40}$/.test(value)))throw Error('Both source commits must be exact Git revisions.');
  // Check every source before removing any target directory.
  for(const name of shared)if(!(await stat(path.join(source,name))).isDirectory())throw Error('Missing congregation source: '+name);
  if(!(await stat(path.join(target,'tv/src'))).isDirectory())throw Error('The target must contain the existing TV application.');
  for(const name of shared){await rm(path.join(target,name),{recursive:true,force:true});await cp(path.join(source,name),path.join(target,name),{recursive:true});}
  const revision=createHash('sha256').update(sourceCommit+'/'+tvCommit).digest('hex').slice(0,20);
  await writeFile(path.join(target,'tv/src/schedule-revision.js'),
    'export const SCHEDULE_REVISION = '+JSON.stringify(revision)+';\nexport const SCHEDULE_SOURCE_COMMIT = '+JSON.stringify(sourceCommit)+';\nexport const TV_SOURCE_COMMIT = '+JSON.stringify(tvCommit)+';\n');
  return {revision,sourceCommit,tvCommit};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3)throw Error('Pass the separate main-branch checkout path.');
  const target=fileURLToPath(new URL('../../',import.meta.url));
  console.log(JSON.stringify(await syncCongregationSource(process.argv[2],target)));
}
