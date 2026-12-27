import {diagnostics} from './lab-diagnostics.js';
import {demo} from './lab.js';
export {demo};
export const isSite=false;
export const canManage=()=>true;
const space=new URLSearchParams(location.search).get('space')==='maple'?'maple':'commons';
export const request=diagnostics.request;
diagnostics.install((path,options={})=>{
    return fetch('./api/'+space+'/'+path,{...options,credentials:'omit',redirect:'error',cache:'no-store'});
});
document.body.hidden=false;
document.querySelector('#journal').href='./api/'+space+'/journal.csv';
import('./app.js');
