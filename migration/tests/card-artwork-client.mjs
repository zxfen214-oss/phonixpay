// Image capability tests for Safari/PWA fallback, with synthetic browser primitives.
import {readFile} from 'node:fs/promises';
import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=await readFile(new URL('../../src/lib/cardArtwork.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2021}}).outputText;
const {prepareCardArtwork}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
let imageReleased, revoked, rendered, encode, bitmapCalls;
const file=new File(['synthetic'],'art.png',{type:'image/png'});
beforeEach(()=>{
 imageReleased=0;revoked=0;rendered=[];bitmapCalls=0;
 globalThis.createImageBitmap=async()=>{bitmapCalls++;return{width:1557,height:1010,close:()=>imageReleased++}};
 globalThis.Image=class{naturalWidth=1557;naturalHeight=1010;set src(_url){queueMicrotask(()=>this.onload())}};
 globalThis.URL.createObjectURL=()=> 'blob:synthetic';globalThis.URL.revokeObjectURL=()=>{revoked++};
 encode=()=>new Blob(['encoded'],{type:'image/webp'});
 globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');const canvas={width:0,height:0,getContext:()=>({drawImage:(_source,_x,_y,w,h)=>rendered.push([w,h])}),toBlob:done=>done(encode(canvas))};return canvas}};
});
test('full artwork aspect ratio is retained and supported WebP encoding is used',async()=>{
 const result=await prepareCardArtwork(file);assert.equal(result.extension,'webp');assert.equal(result.blob.type,'image/webp');assert.deepEqual(rendered,[[1200,778]]);assert.equal(imageReleased,1);
});
test('Safari PNG fallback uses its actual extension and MIME type',async()=>{
 encode=()=>new Blob(['encoded'],{type:'image/png'});const result=await prepareCardArtwork(file);assert.equal(result.extension,'png');assert.equal(result.blob.type,'image/png');
});
test('missing createImageBitmap falls back to an HTML Image and revokes the URL',async()=>{
 globalThis.createImageBitmap=undefined;const result=await prepareCardArtwork(file);assert.equal(result.extension,'webp');assert.equal(revoked,1);assert.equal(bitmapCalls,0);assert.ok(rendered.length);
});
test('unsupported bitmap decoding falls back, and oversized PNG is downsized',async()=>{
 globalThis.createImageBitmap=async()=>{throw Error('unsupported')};encode=canvas=>new Blob([new Uint8Array(canvas.width>900?1024*1024+1:100)],{type:'image/png'});const result=await prepareCardArtwork(file);assert.equal(result.extension,'png');assert.equal(rendered.length,2);assert.deepEqual(rendered[1],[900,584]);assert.equal(revoked,1);
});
test('invalid and oversized inputs are rejected before decoding; processing failure releases resources',async()=>{
 await assert.rejects(prepareCardArtwork(new File(['text'],'x.svg',{type:'image/svg+xml'})),/Choose a PNG/);
 await assert.rejects(prepareCardArtwork(new File([new Uint8Array(10*1024*1024+1)],'big.png',{type:'image/png'})),/under 10 MB/);assert.equal(bitmapCalls,0);
 encode=()=>null;await assert.rejects(prepareCardArtwork(file),/too large/);assert.equal(imageReleased,1);
});
