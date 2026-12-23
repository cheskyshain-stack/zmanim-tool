import test from 'node:test';
import assert from 'node:assert/strict';
import {combineAbortSignals,awaitWithSignal} from '../js/abort-signals.js';

const deferred = () => { let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject}; };
function countedSignal(signal) {
  let count=0;const add=signal.addEventListener.bind(signal),remove=signal.removeEventListener.bind(signal);
  signal.addEventListener=(type,...args)=>{if(type==='abort')count++;return add(type,...args);};
  signal.removeEventListener=(type,...args)=>{if(type==='abort')count--;return remove(type,...args);};
  return ()=>count;
}

test('native composition and fallback preserve first cancellation and clean listeners',async()=>{
  const native=AbortSignal.any;
  try {
    for(const fallback of [false,true]) {
      if(fallback)AbortSignal.any=undefined;
      const a=new AbortController(),b=new AbortController(),left=countedSignal(a.signal),right=countedSignal(b.signal);
      const result=combineAbortSignals([a.signal,b.signal,a.signal]);
      result.addEventListener('abort',()=>{},{once:true});
      b.abort('second input won');a.abort('too late');
      assert.equal(result.reason,'second input won');assert(result.aborted);
      if(fallback){assert.equal(left(),0);assert.equal(right(),0);}
    }
  } finally {AbortSignal.any=native;}
});
test('fallback handles already canceled inputs and an empty list',()=>{
  const native=AbortSignal.any;AbortSignal.any=undefined;
  try {
    const a=new AbortController(),b=new AbortController();a.abort(null);b.abort('later');
    assert.equal(combineAbortSignals([a.signal,b.signal]).reason,null);
    assert.equal(combineAbortSignals([]).aborted,false);
    assert.throws(()=>combineAbortSignals([null]),TypeError);
  } finally {AbortSignal.any=native;}
});
test('one canceled waiter cannot cancel another shared waiter',async()=>{
  const shared=deferred(),controller=new AbortController(),listeners=countedSignal(controller.signal);
  const canceled=awaitWithSignal(shared.promise,controller.signal),other=awaitWithSignal(shared.promise);
  controller.abort(new DOMException('Canceled','AbortError'));
  await assert.rejects(canceled,error=>error.name==='AbortError');assert.equal(listeners(),0);
  shared.resolve('available');assert.equal(await other,'available');
});
test('already aborted waits consume late shared rejections and settled waits remove listeners',async()=>{
  const shared=deferred(),controller=new AbortController();controller.abort('stop');
  await assert.rejects(awaitWithSignal(shared.promise,controller.signal),reason=>reason==='stop');
  shared.reject(Error('late shared rejection'));await new Promise(resolve=>setImmediate(resolve));
  const active=new AbortController(),listeners=countedSignal(active.signal);
  assert.equal(await awaitWithSignal(Promise.resolve(7),active.signal),7);assert.equal(listeners(),0);
  await assert.rejects(awaitWithSignal(Promise.reject(Error('failed')),active.signal),/failed/);assert.equal(listeners(),0);
});
