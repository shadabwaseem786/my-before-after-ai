import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeftRight, Download, ImagePlus, RotateCcw, Save, Undo2, Redo2, Grid2X2, Columns2, WandSparkles } from 'lucide-react';
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

type Slot = 'before'|'after'|'stage3'|'stage4';
type Photo = { name:string; url:string; originalUrl?:string; backgroundRemoved?:boolean; gps?:{latitude:number;longitude:number;capturedAt:string} };
type Transform = { zoom:number; x:number; y:number; rotation:number; fit:'contain'|'cover' };
type Project = { name:string; photos:Record<Slot,Photo|null>; transforms:Record<Slot,Transform>; layout:'side'|'stack'|'grid'; ratio:string; background:string; labels:boolean; gap:number; compareMode?:'side'|'reveal'; reveal?:number; splitPercent?:number; duringEnabled?:boolean; pairedRows?:number; overlayText?:string; overlaySlot?:Slot; overlayEnabled?:boolean; overlayColor?:string; overlaySize?:number; overlayX?:number; overlayY?:number };
const blankTransform=():Transform=>({zoom:1,x:0,y:0,rotation:0,fit:'contain'});
const initialPhotos:Record<Slot,Photo|null>={before:null,after:null,stage3:null,stage4:null};
const initialTransforms:Record<Slot,Transform>={before:blankTransform(),after:blankTransform(),stage3:blankTransform(),stage4:blankTransform()};
const DB='mba-independent-projects-v1';
function dbOpen():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const q=indexedDB.open(DB,1);q.onupgradeneeded=()=>q.result.createObjectStore('projects',{keyPath:'name'});q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
async function saveRecord(record:Project){const db=await dbOpen();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(record);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});db.close();}
async function readRecords():Promise<Project[]>{const db=await dbOpen();const rows=await new Promise<Project[]>((resolve,reject)=>{const q=db.transaction('projects','readonly').objectStore('projects').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});db.close();return rows;}
async function deleteRecord(name:string){const db=await dbOpen();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').delete(name);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});db.close();}

async function fileToData(file:File):Promise<Photo>{
 if(!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type))throw new Error('Supported formats: JPEG, PNG, WebP and AVIF.');
 if(file.size>40*1024*1024)throw new Error('This image exceeds the 40 MB import limit.');
 const source=URL.createObjectURL(file);
 try{
  let bitmap:ImageBitmap|undefined;
  if('createImageBitmap' in window){try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{bitmap=undefined;}}
  let width:number,height:number;
  if(bitmap){width=bitmap.width;height=bitmap.height;}
  else {const img=await new Promise<HTMLImageElement>((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(new Error('The selected image could not be decoded.'));el.src=source;});width=img.naturalWidth;height=img.naturalHeight;}
  if(!width||!height)throw new Error('The selected image has invalid dimensions.');
  const scale=Math.min(1,2400/Math.max(width,height)),outW=Math.max(1,Math.round(width*scale)),outH=Math.max(1,Math.round(height*scale));
  const canvas=document.createElement('canvas');canvas.width=outW;canvas.height=outH;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image processing is unavailable in this browser.');
  if(bitmap)ctx.drawImage(bitmap,0,0,outW,outH);else {const img=await new Promise<HTMLImageElement>((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(new Error('The selected image could not be decoded.'));el.src=source;});ctx.drawImage(img,0,0,outW,outH);}
  bitmap?.close();
  return {name:file.name,url:canvas.toDataURL('image/webp',0.88)};
 }finally{URL.revokeObjectURL(source);}
}
let cachedSegmenter:ImageSegmenter|null=null;
async function getLocalSegmenter():Promise<ImageSegmenter>{
 if(cachedSegmenter)return cachedSegmenter;
 const modelResponse=await fetch('/models/selfie_segmenter.tflite',{cache:'no-store'});
 if(!modelResponse.ok)throw new Error('AI model is missing. In Termux run: npm run setup:model');
 const modelBytes=await modelResponse.arrayBuffer();
 if(modelBytes.byteLength!==249537)throw new Error(`AI model file is invalid (${modelBytes.byteLength} bytes). Reinstall it with: npm run setup:model`);
 const digest=await crypto.subtle.digest('SHA-256',modelBytes);
 const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!=='191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b')throw new Error('AI model checksum failed. Reinstall it with: npm run setup:model');
 const vision=await FilesetResolver.forVisionTasks('/mediapipe/wasm');
 const instance=await ImageSegmenter.createFromOptions(vision,{baseOptions:{modelAssetPath:'/models/selfie_segmenter.tflite',delegate:'CPU'},runningMode:'IMAGE',outputCategoryMask:false,outputConfidenceMasks:true});
 cachedSegmenter=instance;return instance;
}
const slots:Slot[]=['before','after','stage3','stage4'];
const slotLabel:Record<Slot,string>={before:'BEFORE',after:'AFTER',stage3:'DURING',stage4:'STAGE 4'};

function GesturePad({photo,transform,onStart,onChange}:{photo:Photo;transform:Transform;onStart:()=>void;onChange:(next:Transform)=>void}){
 const points=useRef<Map<number,{x:number;y:number}>>(new Map());
 const initial=useRef<{transform:Transform;distance:number;angle:number;centerX:number;centerY:number}|null>(null);
 const padRef=useRef<HTMLDivElement>(null);
 function metrics(){
  const values=[...points.current.values()];
  if(values.length>=2){const a=values[0],b=values[1];return {distance:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI,centerX:(a.x+b.x)/2,centerY:(a.y+b.y)/2};}
  if(values.length===1)return {distance:0,angle:0,centerX:values[0].x,centerY:values[0].y};
  return null;
 }
 function down(e:ReactPointerEvent<HTMLDivElement>){
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
  points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const m=metrics();if(!initial.current&&m){onStart();initial.current={transform:{...transform},...m};}
  else if(m&&initial.current){initial.current={...initial.current,distance:m.distance,angle:m.angle,centerX:m.centerX,centerY:m.centerY};}
 }
 function move(e:ReactPointerEvent<HTMLDivElement>){
  if(!points.current.has(e.pointerId))return;
  points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const m=metrics(),start=initial.current;if(!m||!start)return;
  const rect=padRef.current?.getBoundingClientRect();if(!rect)return;
  if(points.current.size===1){
   const dx=m.centerX-start.centerX,dy=m.centerY-start.centerY;
   onChange({...start.transform,x:Math.max(-100,Math.min(100,start.transform.x+dx/rect.width*100)),y:Math.max(-100,Math.min(100,start.transform.y+dy/rect.height*100))});
  }else{
   const ratio=start.distance?m.distance/start.distance:1;
   let delta=m.angle-start.angle;if(delta>180)delta-=360;if(delta< -180)delta+=360;
   onChange({...start.transform,zoom:Math.max(.5,Math.min(3,start.transform.zoom*ratio)),rotation:Math.max(-180,Math.min(180,start.transform.rotation+delta))});
  }
 }
 function up(e:ReactPointerEvent<HTMLDivElement>){
  points.current.delete(e.pointerId);
  const m=metrics();
  if(!m){initial.current=null;return;}
  initial.current={transform:{...transform},...m};
 }
 return <div ref={padRef} className="gesture-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="application" aria-label="Drag to reposition; pinch to zoom; twist two fingers to rotate">
  <img draggable={false} src={photo.url} alt="" style={{objectFit:transform.fit,transform:`translate(${transform.x}%, ${transform.y}%) scale(${transform.zoom}) rotate(${transform.rotation}deg)`}}/>
  <span className="gesture-hint">Drag · Pinch to zoom · Twist to rotate</span>
 </div>;
}

export default function App(){
 const [photos,setPhotos]=useState(initialPhotos),[transforms,setTransforms]=useState(initialTransforms);
 const [layout,setLayout]=useState<'side'|'stack'|'grid'>('side'),[ratio,setRatio]=useState('4:3'),[background,setBackground]=useState('#171a21'),[labels,setLabels]=useState(true),[gap,setGap]=useState(12),[projectName,setProjectName]=useState('My comparison'),[compareMode,setCompareMode]=useState<'side'|'reveal'>('side'),[reveal,setReveal]=useState(50),[splitPercent,setSplitPercent]=useState(50);
 const [saved,setSaved]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [aiBusy,setAiBusy]=useState(false),[aiSlot,setAiSlot]=useState<Slot>('before');
 const [activeTool,setActiveTool]=useState('Photo');
 const [duringEnabled,setDuringEnabled]=useState(false),[pairedRows,setPairedRows]=useState(1);
 const [progressNaming,setProgressNaming]=useState(false);
 const displaySlotLabel=(slot:Slot)=>progressNaming?({before:'BEFORE',after:'STAGE-1',stage3:'STAGE-2',stage4:'AFTER'} as Record<Slot,string>)[slot]:slotLabel[slot];
 const [overlayText,setOverlayText]=useState(''),[overlaySlot,setOverlaySlot]=useState<Slot>('before'),[overlayEnabled,setOverlayEnabled]=useState(false),[overlayColor,setOverlayColor]=useState('#ffffff'),[overlaySize,setOverlaySize]=useState(24),[overlayX,setOverlayX]=useState(50),[overlayY,setOverlayY]=useState(50);
 const [history,setHistory]=useState<string[]>([]),[future,setFuture]=useState<string[]>([]);
 const canvasRef=useRef<HTMLCanvasElement>(null);
 const pasteTarget=useRef<Slot>('before');
 const cameraInputRef=useRef<HTMLInputElement>(null);
 const galleryInputRef=useRef<HTMLInputElement>(null);
 const [photoChooserOpen,setPhotoChooserOpen]=useState(false);
 const [cameraSlot,setCameraSlot]=useState<Slot>('before');
 const [gpsTagging,setGpsTagging]=useState(false);
 const splitDrag=useRef(false); const overlayDrag=useRef(false);
 function updateSplitFromPointer(e:ReactPointerEvent<HTMLDivElement>){
  const rect=e.currentTarget.parentElement?.getBoundingClientRect();if(!rect)return;
  const raw=layout==='stack'?((e.clientY-rect.top)/rect.height)*100:((e.clientX-rect.left)/rect.width)*100;
  setSplitPercent(Math.max(25,Math.min(75,Math.round(raw))));
 }
 function startSplitDrag(e:ReactPointerEvent<HTMLDivElement>){
  e.preventDefault();e.stopPropagation();splitDrag.current=true;e.currentTarget.setPointerCapture(e.pointerId);
  setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);updateSplitFromPointer(e);
 }
 function moveSplitDrag(e:ReactPointerEvent<HTMLDivElement>){if(splitDrag.current)updateSplitFromPointer(e);}
 function stopSplitDrag(){splitDrag.current=false;}
 function startOverlayDrag(e:ReactPointerEvent<HTMLSpanElement>){
  e.preventDefault();e.stopPropagation();overlayDrag.current=true;
  e.currentTarget.setPointerCapture(e.pointerId);
  setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);
 }
 function moveOverlayDrag(e:ReactPointerEvent<HTMLSpanElement>){
  if(!overlayDrag.current)return;
  const rect=e.currentTarget.parentElement?.getBoundingClientRect();if(!rect)return;
  setOverlayX(Math.max(3,Math.min(97,Math.round((e.clientX-rect.left)/rect.width*100))));
  setOverlayY(Math.max(5,Math.min(95,Math.round((e.clientY-rect.top)/rect.height*100))));
 }
 function stopOverlayDrag(){overlayDrag.current=false;}


 const ratioValue=useMemo(()=>{const[w,h]=ratio.split(':').map(Number);return w/h;},[ratio]);
 const rowMode=pairedRows>1;
 const visibleSlots:Slot[]=rowMode?['before','after','stage3','stage4']:(layout==='grid'?slots:(duringEnabled?['before','stage3','after']:['before','after']));
 const required=visibleSlots; const ready=required.every(s=>photos[s]);
 function snapshot(){return JSON.stringify({photos,transforms,layout,ratio,background,labels,gap,projectName,compareMode,reveal,splitPercent,duringEnabled,pairedRows,overlayText,overlaySlot,overlayEnabled,overlayColor,overlaySize,overlayX,overlayY});}
 function commit(fn:()=>void){setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);fn();}
 async function choose(slot:Slot,file?:File,gps?:{latitude:number;longitude:number;capturedAt:string}){if(!file)return;setError('');try{const photo=await fileToData(file);commit(()=>setPhotos(p=>({...p,[slot]:gps?{...photo,gps}:photo})));if(gps)setNotice('Photo captured with GPS coordinates saved in this project.');}catch(e){setError(e instanceof Error?e.message:'Image import failed.');}}
 async function capturePhoto(slot:Slot){setCameraSlot(slot);if(gpsTagging){if(!navigator.geolocation){setNotice('Location is unavailable; opening camera without GPS.');cameraInputRef.current?.click();return;}navigator.geolocation.getCurrentPosition(position=>{(window as Window & {__captureGps?:{latitude:number;longitude:number;capturedAt:string}}).__captureGps={latitude:position.coords.latitude,longitude:position.coords.longitude,capturedAt:new Date().toISOString()};cameraInputRef.current?.click();},()=>{(window as Window & {__captureGps?:{latitude:number;longitude:number;capturedAt:string}}).__captureGps=undefined;setNotice('Location permission unavailable; camera will open without GPS.');cameraInputRef.current?.click();},{enableHighAccuracy:true,timeout:10000,maximumAge:0});}else{(window as Window & {__captureGps?:{latitude:number;longitude:number;capturedAt:string}}).__captureGps=undefined;cameraInputRef.current?.click();}}
 function handleCameraFile(file?:File){const holder=window as Window & {__captureGps?:{latitude:number;longitude:number;capturedAt:string}};const gps=holder.__captureGps;void choose(cameraSlot,file,gps);delete holder.__captureGps;}
 function openPhotoChooser(slot:Slot){setCameraSlot(slot);pasteTarget.current=slot;setPhotoChooserOpen(true);}
 function chooseFromGallery(){setPhotoChooserOpen(false);galleryInputRef.current?.click();}
 function chooseFromCamera(){setPhotoChooserOpen(false);void capturePhoto(cameraSlot);}
 async function pasteFromClipboard(slot:Slot){
  pasteTarget.current=slot;setError('');
  try{
   if(!navigator.clipboard?.read)throw new Error('Clipboard image access is not available here. Copy an image, click this photo panel, then press Ctrl+V.');
   const items=await navigator.clipboard.read();
   for(const item of items){const type=item.types.find(t=>t.startsWith('image/'));if(type){const blob=await item.getType(type);const ext=type.split('/')[1]?.replace('jpeg','jpg')||'png';await choose(slot,new File([blob],`pasted-photo.${ext}`,{type}));return;}}
   throw new Error('No image found in clipboard. Copy an image first, then try Paste photo.');
  }catch(e){setError(e instanceof Error?e.message:'Could not read an image from clipboard. Try Ctrl+V in the selected photo panel.');}
 }
 useEffect(()=>{
  const onPaste=(event:ClipboardEvent)=>{
   const files=Array.from(event.clipboardData?.items||[]).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((f):f is File=>!!f);
   if(!files.length)return;
   event.preventDefault();void choose(pasteTarget.current,files[0]);
  };
  window.addEventListener('paste',onPaste);
  return ()=>window.removeEventListener('paste',onPaste);
 },[]);

 function applyPreset(kind:string){commit(()=>{
  setDuringEnabled(false);setPairedRows(1);setCompareMode('side');
  setProgressNaming(kind==='Progress');
  if(kind==='Minimal'){setLayout('side');setRatio('4:3');setBackground('#171a21');setGap(8);setLabels(true);}
  if(kind==='Editorial'){setLayout('stack');setRatio('3:4');setBackground('#e7e1d6');setGap(16);setLabels(true);}
  if(kind==='Social'){setLayout('side');setRatio('1:1');setBackground('#111111');setGap(4);setLabels(true);}
  if(kind==='Progress'){setLayout('grid');setRatio('1:1');setBackground('#171a21');setGap(8);setLabels(true);}
  if(kind==='Landscape'){setLayout('side');setRatio('16:9');setBackground('#f4f4f4');setGap(10);setLabels(true);}
  if(kind==='Portrait'){setLayout('stack');setRatio('4:5');setBackground('#f7f2eb');setGap(10);setLabels(true);}
  if(kind==='Three stages'){setLayout('side');setRatio('3:4');setBackground('#171a21');setGap(8);setLabels(true);setDuringEnabled(true);}
  if(kind==='Four stages'){setLayout('grid');setRatio('1:1');setBackground('#171a21');setGap(8);setLabels(true);setPairedRows(2);}
 });}
 function undo(){if(!history.length)return;const current=snapshot();const prev=JSON.parse(history[history.length-1]);setFuture(f=>[...f,current]);setHistory(h=>h.slice(0,-1));setPhotos(prev.photos);setTransforms(prev.transforms);setLayout(prev.layout);setRatio(prev.ratio);setBackground(prev.background);setLabels(prev.labels);setGap(prev.gap);setProjectName(prev.projectName);setCompareMode(prev.compareMode||'side');setReveal(prev.reveal??50);setSplitPercent(prev.splitPercent??50);setDuringEnabled(prev.duringEnabled??false);setPairedRows(prev.pairedRows??1);setOverlayText(prev.overlayText??'');setOverlaySlot(prev.overlaySlot??'before');setOverlayEnabled(prev.overlayEnabled??false);setOverlayColor(prev.overlayColor??'#ffffff');setOverlaySize(prev.overlaySize??24);setOverlayX(prev.overlayX??50);setOverlayY(prev.overlayY??50);}
 function redo(){if(!future.length)return;const current=snapshot();const next=JSON.parse(future[future.length-1]);setHistory(h=>[...h,current]);setFuture(f=>f.slice(0,-1));setPhotos(next.photos);setTransforms(next.transforms);setLayout(next.layout);setRatio(next.ratio);setBackground(next.background);setLabels(next.labels);setGap(next.gap);setProjectName(next.projectName);setCompareMode(next.compareMode||'side');setReveal(next.reveal??50);setSplitPercent(next.splitPercent??50);setDuringEnabled(next.duringEnabled??false);setPairedRows(next.pairedRows??1);setOverlayText(next.overlayText??'');setOverlaySlot(next.overlaySlot??'before');setOverlayEnabled(next.overlayEnabled??false);setOverlayColor(next.overlayColor??'#ffffff');setOverlaySize(next.overlaySize??24);setOverlayX(next.overlayX??50);setOverlayY(next.overlayY??50);}
 async function saveProject(){try{await saveRecord({name:projectName.trim()||'My comparison',photos,transforms,layout,ratio,background,labels,gap,compareMode,reveal,splitPercent,duringEnabled,pairedRows,overlayText,overlaySlot,overlayEnabled,overlayColor,overlaySize,overlayX,overlayY});setSaved((await readRecords()).map(p=>p.name));setNotice('Project saved on this device.');}catch{setError('Could not save project in local storage.');}}
 async function loadProject(name:string){const p=(await readRecords()).find(x=>x.name===name);if(!p)return;commit(()=>{setProjectName(p.name);setPhotos(p.photos);setTransforms(p.transforms);setLayout(p.layout);setRatio(p.ratio);setBackground(p.background);setLabels(p.labels);setGap(p.gap);setCompareMode(p.compareMode||'side');setReveal(p.reveal??50);setSplitPercent(p.splitPercent??50);setDuringEnabled(p.duringEnabled??false);setPairedRows(p.pairedRows??1);setOverlayText(p.overlayText??'');setOverlaySlot(p.overlaySlot??'before');setOverlayEnabled(p.overlayEnabled??false);setOverlayColor(p.overlayColor??'#ffffff');setOverlaySize(p.overlaySize??24);setOverlayX(p.overlayX??50);setOverlayY(p.overlayY??50);});setNotice('Project opened.');}
 async function duplicateProject(){try{const baseName=(projectName.trim()||'My comparison')+' copy';const rows=await readRecords();let candidate=baseName,n=2;while(rows.some(r=>r.name.toLowerCase()===candidate.toLowerCase()))candidate=baseName+' '+n++;const copy:Project={name:candidate,photos,transforms,layout,ratio,background,labels,gap,compareMode,reveal,splitPercent,duringEnabled,pairedRows,overlayText,overlaySlot,overlayEnabled,overlayColor,overlaySize,overlayX,overlayY};await saveRecord(copy);setProjectName(candidate);setSaved((await readRecords()).map(r=>r.name));setNotice('A separate project copy was created on this device.');}catch{setError('Could not duplicate this project.');}}
 async function deleteProject(){const name=projectName.trim();if(!name||!saved.includes(name)){setError('Open a saved project before deleting it.');return;}if(!window.confirm('Delete the saved project “'+name+'” from this device? This cannot be undone.'))return;try{await deleteRecord(name);setSaved((await readRecords()).map(r=>r.name));setProjectName('My comparison');setNotice('Saved project deleted. Your current photos remain in the editor.');}catch{setError('Could not delete the saved project.');}}

 useEffect(()=>{readRecords().then(rows=>setSaved(rows.map(p=>p.name))).catch(()=>{});},[]);
 function swap(){commit(()=>{setPhotos(p=>({...p,before:p.after,after:p.before}));setTransforms(t=>({...t,before:t.after,after:t.before}));});}
 async function removeBackground(slot:Slot){const photo=photos[slot];if(!photo)return;setAiBusy(true);setError('');setNotice('');
 try{
  const segmenter=await getLocalSegmenter();
  const img=await new Promise<HTMLImageElement>((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(new Error('Could not decode this photo.'));el.src=photo.url;});
  const result=segmenter.segment(img);const mask=result.confidenceMasks?.[0];if(!mask){result.close();throw new Error('The model did not return a person confidence mask. Check that the official Selfie Segmenter model is installed.');}
  const w=img.naturalWidth,h=img.naturalHeight,maskW=mask.width,maskH=mask.height;
  const maskCanvas=document.createElement('canvas');maskCanvas.width=maskW;maskCanvas.height=maskH;
  const mctx=maskCanvas.getContext('2d');if(!mctx){result.close();throw new Error('Canvas is unavailable.');}
  const values=mask.getAsFloat32Array();const pixels=mctx.createImageData(maskW,maskH);
  for(let i=0;i<values.length;i++){const alpha=Math.max(0,Math.min(255,Math.round(values[i]*255)));const j=i*4;pixels.data[j]=255;pixels.data[j+1]=255;pixels.data[j+2]=255;pixels.data[j+3]=alpha;}
  mctx.putImageData(pixels,0,0);
  const out=document.createElement('canvas');out.width=w;out.height=h;const ctx=out.getContext('2d');if(!ctx){result.close();throw new Error('Canvas is unavailable.');}
  ctx.drawImage(img,0,0,w,h);ctx.globalCompositeOperation='destination-in';ctx.drawImage(maskCanvas,0,0,w,h);ctx.globalCompositeOperation='source-over';
  const cleaned={...photo,originalUrl:photo.originalUrl||photo.url,url:out.toDataURL('image/png'),backgroundRemoved:true};
  commit(()=>setPhotos(prev=>({...prev,[slot]:cleaned})));
  result.close();setNotice('Background removed locally. The original remains available through Restore original.');
 }catch(e){setError(e instanceof Error?e.message:'Local background removal failed. Ensure the model files are installed in public/.');}
 finally{setAiBusy(false);}
 }
 function restoreBackground(slot:Slot){const photo=photos[slot];if(!photo?.originalUrl)return;commit(()=>setPhotos(prev=>({...prev,[slot]:{name:photo.name,url:photo.originalUrl!,backgroundRemoved:false}})));setNotice('Original photo restored.');}
 async function exportImage(){if(!ready||busy)return;setBusy(true);setError('');try{const canvas=canvasRef.current!,width=1800,height=Math.round(width/ratioValue);canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas is unavailable.');ctx.fillStyle=background;ctx.fillRect(0,0,width,height);const exportSlots:Slot[]=rowMode?visibleSlots:(layout==='grid'?slots:visibleSlots);const count=exportSlots.length,vertical=!rowMode&&layout==='stack',cols=rowMode?2:layout==='grid'?2:vertical?1:count,rows=rowMode?pairedRows:layout==='grid'?2:vertical?count:1;const g=gap*width/900,cellW=(width-g*(cols-1))/cols,cellH=(height-g*(rows-1))/rows;
 const drawPhoto=async(slot:Slot,x:number,y:number,w:number,h:number,clip?:{x:number;width:number})=>{const photo=photos[slot]!,tr=transforms[slot],img=await new Promise<HTMLImageElement>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('An image could not be decoded.'));im.src=photo.url;});ctx.save();ctx.beginPath();ctx.rect(clip?x+clip.x:x,y,clip?clip.width:w,h);ctx.clip();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.translate(x+w/2,y+h/2);ctx.rotate(tr.rotation*Math.PI/180);const scale=(tr.fit==='cover'?Math.max(w/img.naturalWidth,h/img.naturalHeight):Math.min(w/img.naturalWidth,h/img.naturalHeight))*tr.zoom;ctx.drawImage(img,-img.naturalWidth*scale/2+tr.x*w/100,-img.naturalHeight*scale/2+tr.y*h/100,img.naturalWidth*scale,img.naturalHeight*scale);ctx.restore();};
 if(layout!=='grid'&&compareMode==='reveal'){await drawPhoto('before',0,0,width,height);await drawPhoto('after',0,0,width,height,{x:0,width:width*reveal/100});if(labels){ctx.fillStyle='#0009';ctx.fillRect(18,18,125,42);ctx.fillStyle='#fff';ctx.font='600 19px Arial';ctx.fillText('BEFORE',31,46);ctx.fillRect(width-143,18,125,42);ctx.fillText('AFTER',width-130,46);}}
 else {for(let i=0;i<count;i++){const slot=exportSlots[i],col=i%cols,row=Math.floor(i/cols);let x=col*(cellW+g),y=row*(cellH+g),w=cellW,h=cellH;
 if(!rowMode&&layout==='side'&&count===2){const available=width-g,first=available*splitPercent/100;w=col===0?first:available-first;x=col===0?0:first+g;}
 if(!rowMode&&layout==='stack'&&count===2){const available=height-g,first=available*splitPercent/100;h=row===0?first:available-first;y=row===0?0:first+g;}
 await drawPhoto(slot,x,y,w,h);if(overlayEnabled&&overlayText.trim()&&overlaySlot===slot){ctx.save();ctx.font=`700 ${overlaySize*width/900}px Arial`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=Math.max(2,width/450);ctx.strokeStyle='rgba(0,0,0,.55)';ctx.fillStyle=overlayColor;const tx=x+w*overlayX/100,ty=y+h*overlayY/100;
 const lines=overlayText.split('\\n');const lineHeight=overlaySize*width/900*1.2;
 lines.forEach((line,index)=>{const ly=ty+(index-(lines.length-1)/2)*lineHeight;ctx.strokeText(line,tx,ly,Math.max(30,w-24));ctx.fillText(line,tx,ly,Math.max(30,w-24));});ctx.restore();}if(labels&&!rowMode){ctx.fillStyle='#0009';ctx.fillRect(x+18,y+18,125,42);ctx.fillStyle='#fff';ctx.font='600 19px Arial';ctx.fillText(displaySlotLabel(slot),x+31,y+46);}}}
 if(rowMode){const divider=6;ctx.fillStyle='#ffffff';ctx.fillRect(width/2-divider/2,0,divider,height);ctx.fillRect(0,height/2-divider/2,width,divider);const bandH=58,half=width/2;ctx.fillStyle='#e63e50';ctx.fillRect(0,0,half,bandH);ctx.fillStyle='#188b75';ctx.fillRect(half,0,half,bandH);ctx.fillStyle='#fff';ctx.font='bold 28px Arial';ctx.textAlign='center';ctx.fillText('BEFORE',half/2,39);ctx.fillText('AFTER',half+half/2,39);ctx.fillStyle='#e63e50';ctx.fillRect(0,height-bandH,half,bandH);ctx.fillStyle='#188b75';ctx.fillRect(half,height-bandH,half,bandH);ctx.fillStyle='#fff';ctx.fillText('BEFORE',half/2,height-19);ctx.fillText('AFTER',half+half/2,height-19);ctx.textAlign='start';}
 const blob=await new Promise<Blob>((res,rej)=>canvas.toBlob(b=>b?res(b):rej(new Error('PNG export failed.')),'image/png'));const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(projectName.trim().replace(/[^a-z0-9-_]+/gi,'-')||'comparison')+'.png';a.click();URL.revokeObjectURL(url);
 }catch(e){setError(e instanceof Error?e.message:'Export failed.');}finally{setBusy(false);}}
 return <main className="shell"><header className="top"><div className="brand"><span className="mark"><ArrowLeftRight size={19}/></span><div><b>BEFORE/AFTER</b><small>BY SHADAB WASEEM</small></div></div><span className="privacy">● Photos stay on this device</span></header>
 <section className="intro"><div className="eyebrow">PHOTO COMPARISON WORKSPACE</div><h1>Show the change.<br/><em>Keep the details.</em></h1><p>A focused studio for photo comparisons. Images and saved projects remain in this browser; there is no photo upload service.</p></section>

 <section className="mobile-editor">
  <div className="mobile-topbar">
   <button className="mobile-icon" aria-label="Settings" onClick={()=>setActiveTool('Settings')}>⚙</button>
   <div className="mobile-brand">BEFORE/AFTER BY SHADAB WASEEM</div>
   <button className="mobile-text" onClick={()=>{commit(()=>{setPhotos(initialPhotos);setTransforms(initialTransforms);setLayout('side');setRatio('4:3');setGap(12);setSplitPercent(50);setCompareMode('side');setLabels(true);});setError('');setNotice('Editor reset.');}}>Reset</button>
   <button className="mobile-save" onClick={saveProject}>Save</button>
  </div>
  <div className={`mobile-canvas ${layout} ${duringEnabled?'during-enabled':''} ${rowMode?'paired-rows':''}`} style={{background,aspectRatio:String(ratioValue),height:`${100/ratioValue}vw`,minHeight:0,maxHeight:'none',flex:'none',['--canvas-ratio' as string]:String(ratioValue),gap:gap+'px',['--pair-gap' as string]:gap+'px',display:(duringEnabled||rowMode)&&layout!=='grid'?'grid':undefined,
   gridTemplateColumns:rowMode?'repeat(2,minmax(0,1fr))':layout==='side'?(duringEnabled?'repeat(3,minmax(0,1fr))':`calc(${splitPercent}% - ${gap/2}px) calc(${100-splitPercent}% - ${gap/2}px)`):layout==='grid'?'1fr 1fr':undefined,
   gridTemplateRows:rowMode?`repeat(${pairedRows},minmax(0,1fr))`:layout==='stack'?(duringEnabled?'repeat(3,minmax(0,1fr))':`calc(${splitPercent}% - ${gap/2}px) calc(${100-splitPercent}% - ${gap/2}px)`):layout==='grid'?'1fr 1fr':undefined}}>
   {rowMode&&<><div className="paired-column-head paired-top"><span>BEFORE</span><span>AFTER</span></div><div className="paired-column-head paired-bottom"><span>BEFORE</span><span>AFTER</span></div></>}
   {rowMode?<>{[['before','after'],['stage3','stage4']].map((pair,rowIndex)=><div className="paired-photo-row" key={rowIndex}>{pair.map(rawSlot=>{const slot=rawSlot as Slot;return photos[slot]?<figure key={slot} onClick={()=>openPhotoChooser(slot)}><img src={photos[slot]!.url} alt={displaySlotLabel(slot)} style={{objectFit:transforms[slot].fit,transform:`translate(${transforms[slot].x/2}%,${transforms[slot].y/2}%) scale(${transforms[slot].zoom}) rotate(${transforms[slot].rotation}deg)`}}/>{overlayEnabled&&overlayText.trim()&&overlaySlot===slot&&<span className="photo-text-overlay" style={{color:overlayColor,fontSize:`${overlaySize}px`,left:`${overlayX}%`,top:`${overlayY}%`}}
 onPointerDown={startOverlayDrag} onPointerMove={moveOverlayDrag} onPointerUp={stopOverlayDrag} onPointerCancel={stopOverlayDrag}
 role="button" aria-label="Drag text on photo" title="Drag to position text">{overlayText}</span>}</figure>:<div key={slot} className={`mobile-photo-slot paired-slot ${slot}`} onClick={()=>openPhotoChooser(slot)}><span>＋</span><small>Add {displaySlotLabel(slot)} photo</small></label>})}</div>)}</>:ready?(compareMode==='reveal'&&layout!=='grid'&&!rowMode?<div className="reveal-stage">
    <img className="reveal-base" src={photos.before!.url} alt="Before" style={{objectFit:transforms.before.fit,transform:`translate(${transforms.before.x/2}%,${transforms.before.y/2}%) scale(${transforms.before.zoom}) rotate(${transforms.before.rotation}deg)`}}/>
    <div className="reveal-top" style={{clipPath:`inset(0 ${100-reveal}% 0 0)`}}><img src={photos.after!.url} alt="After" style={{objectFit:transforms.after.fit,transform:`translate(${transforms.after.x/2}%,${transforms.after.y/2}%) scale(${transforms.after.zoom}) rotate(${transforms.after.rotation}deg)`}}/></div>
    <div className="reveal-line" style={{left:`${reveal}%`}}><span/></div>
    {labels&&<><span className="reveal-label before-label">BEFORE</span><span className="reveal-label after-label">AFTER</span></>}
   </div>:<>{visibleSlots.map(slot=><figure key={slot} className={`photo-panel ${slot}`} onClick={()=>openPhotoChooser(slot)}><img src={photos[slot]!.url} alt={displaySlotLabel(slot)} style={{objectFit:transforms[slot].fit,transform:`translate(${transforms[slot].x/2}%,${transforms[slot].y/2}%) scale(${transforms[slot].zoom}) rotate(${transforms[slot].rotation}deg)`}}/>{labels&&<figcaption>{displaySlotLabel(slot)}</figcaption>}{overlayEnabled&&overlayText.trim()&&overlaySlot===slot&&<span className="photo-text-overlay" style={{color:overlayColor,fontSize:`${overlaySize}px`,left:`${overlayX}%`,top:`${overlayY}%`}}
 onPointerDown={startOverlayDrag} onPointerMove={moveOverlayDrag} onPointerUp={stopOverlayDrag} onPointerCancel={stopOverlayDrag}
 role="button" aria-label="Drag text on photo" title="Drag to position text">{overlayText}</span>}</figure>)}</>):<div className={`mobile-empty ${layout}`}>{visibleSlots.map(slot=><div key={slot} className={`mobile-photo-slot ${slot}`} onClick={()=>openPhotoChooser(slot)} style={{background:slot==='before'?'#cbd9e8':slot==='after'?'#e6cfd0':'#d8d8d8'}}><span>▧</span><small>Select Photo</small><b>{displaySlotLabel(slot)}</b></label>)}</div>}
   {layout!=='grid'&&!rowMode&&compareMode!=='reveal'&&<div className={`partition-handle ${layout}`} role="slider" aria-label="Resize Before and After partition" aria-valuemin={25} aria-valuemax={75} aria-valuenow={splitPercent} onPointerDown={startSplitDrag} onPointerMove={moveSplitDrag} onPointerUp={stopSplitDrag} onPointerCancel={stopSplitDrag} style={layout==='stack'?{top:`${splitPercent}%`}:{left:`${splitPercent}%`}}><span/></div>}
   {layout!=='grid'&&!rowMode&&compareMode!=='reveal'&&<div className={`comparison-direction-arrow ${layout==='stack'?'vertical':''}`} aria-hidden="true" style={layout==='stack'?{top:`${splitPercent}%`}:{left:`${splitPercent}%`}}><span>{layout==='stack'?'↓':'➜'}</span></div>}
   {layout==='grid'&&!rowMode&&<><div className="comparison-direction-arrow grid-arrow grid-arrow-top" aria-hidden="true"><span>➜</span></div><div className="comparison-direction-arrow grid-arrow grid-arrow-bottom" aria-hidden="true"><span>➜</span></div></>}
  </div>
  <div className="mobile-status">{notice&&<span>{notice}</span>}{error&&<span className="error">{error}</span>}</div>
  <input ref={galleryInputRef} type="file" accept="image/*" hidden onChange={e=>{void choose(cameraSlot,e.target.files?.[0]);e.currentTarget.value='';}} />
  <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" hidden onChange={e=>{handleCameraFile(e.target.files?.[0]);e.currentTarget.value='';}} />
  {photoChooserOpen&&<div role="dialog" aria-modal="true" aria-label="Choose photo source" className="photo-source-backdrop" onClick={()=>setPhotoChooserOpen(false)}><div className="photo-source-dialog" onClick={e=>e.stopPropagation()}><b>{photos[cameraSlot]?'Replace':'Add'} {displaySlotLabel(cameraSlot)} photo</b><p>Choose where to get your photo.</p><button type="button" onClick={chooseFromGallery}>Upload from Gallery</button><button type="button" onClick={chooseFromCamera}>Take Photo with Camera</button><button type="button" className="photo-source-cancel" onClick={()=>setPhotoChooserOpen(false)}>Cancel</button></div></div>}
  <div className="mobile-tool-panel">
   {activeTool==='Photo'&&<><div className="mobile-options camera-options"><label><input type="checkbox" checked={gpsTagging} onChange={e=>setGpsTagging(e.target.checked)}/> Add GPS location (optional) <small>Saved with the project; not embedded in exported image metadata.</small></label>{visibleSlots.map(slot=><button key={slot} onClick={()=>capturePhoto(slot)}>Take {displaySlotLabel(slot)} photo</button>)}</div><div className="mobile-panel-row photo-stage-row">{visibleSlots.filter(slot=>slot!=='stage4').map(slot=><label className={`mobile-mini-photo ${slot==='stage3'?'during-mini-photo':''}`} key={slot}>{photos[slot]?<img src={photos[slot]!.url}/>:<span>＋</span>}<small>{displaySlotLabel(slot)}</small><input type="file" accept="image/*" onChange={e=>choose(slot,e.target.files?.[0])}/></label>)}{!duringEnabled&&!rowMode&&layout!=='grid'&&<button className="mobile-mini-photo add-during-card" onClick={()=>commit(()=>setDuringEnabled(true))}><span>＋</span><small>ADD DURING</small></button>}</div></>}
   {activeTool==='Ratio'&&<div className="mobile-options">{['1:1','4:5','3:4','9:16','16:9','19:11'].map(v=><button className={ratio===v?'selected':''} onClick={()=>commit(()=>setRatio(v))}>{v}</button>)}</div>}
   {activeTool==='Frame'&&<div className="mobile-frame-panel"><div className="mobile-options">{['side','stack','grid'].map(v=><button className={layout===v?'selected':''} onClick={()=>commit(()=>setLayout(v as 'side'|'stack'|'grid'))}>{v==='side'?'Split':v==='stack'?'Stack':'4 Grid'}</button>)}{layout!=='grid'&&!rowMode&&<button className={duringEnabled?'selected':''} onClick={()=>commit(()=>{setDuringEnabled(v=>!v);setCompareMode('side');})}>{duringEnabled?'✓ During on':'+ Add During'}</button>}{layout!=='grid'&&<button className={rowMode?'selected':''} onClick={()=>commit(()=>{setPairedRows(v=>v===1?2:1);setDuringEnabled(false);setCompareMode('side');})}>{rowMode?'✓ 2 photo rows':'＋ Add photo row'}</button>}{[0,4,8,12,20].map(v=><button className={gap===v?'selected':''} onClick={()=>commit(()=>setGap(v))}>Gap {v}</button>)}</div>{layout!=='grid'&&!duringEnabled&&!rowMode&&<label className="split-range">Partition <strong>{splitPercent}% / {100-splitPercent}%</strong><input type="range" min="25" max="75" value={splitPercent} onPointerDown={()=>{setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);}} onChange={e=>setSplitPercent(Number(e.target.value))}/></label>}</div>}
   {activeTool==='Template'&&<div className="template-gallery">{[{name:'Minimal',kind:'side',desc:'Side by side'},{name:'Editorial',kind:'stack',desc:'Top and bottom'},{name:'Social',kind:'split',desc:'Square comparison'},{name:'Progress',kind:'grid',desc:'Four photo grid'},{name:'Landscape',kind:'wide',desc:'Wide format'},{name:'Portrait',kind:'portrait',desc:'Portrait format'},{name:'Three stages',kind:'three',desc:'Before · During · After'},{name:'Four stages',kind:'four',desc:'Two comparison rows'}].map(t=><button className="template-card" key={t.name} onClick={()=>applyPreset(t.name)}><span className={`template-preview ${t.kind}`}><i/><i/><i/><i/><b>BEFORE</b><em>AFTER</em></span><strong>{t.name}</strong><small>{t.desc}</small></button>)}</div>}
   {activeTool==='Arrow'&&<div className="mobile-arrow-panel"><div className="mobile-options"><button onClick={swap}>Swap Before / After</button><button className={compareMode==='side'?'selected':''} onClick={()=>commit(()=>setCompareMode('side'))}>Separate</button><button className={compareMode==='reveal'?'selected':''} disabled={layout==='grid'} onClick={()=>commit(()=>setCompareMode('reveal'))}>Reveal</button><button onClick={()=>commit(()=>setReveal(50))}>Center reveal</button></div>{compareMode==='reveal'&&layout!=='grid'&&<label className="split-range">Reveal <strong>{reveal}%</strong><input type="range" min="0" max="100" value={reveal} onChange={e=>setReveal(Number(e.target.value))}/></label>}</div>}
   {activeTool==='Text'&&<div className="mobile-text-panel"><div className="mobile-options"><button className={labels?'selected':''} onClick={()=>commit(()=>setLabels(true))}>Show labels</button><button className={!labels?'selected':''} onClick={()=>commit(()=>setLabels(false))}>Hide labels</button></div><button className={overlayEnabled?'selected':''} onClick={()=>commit(()=>setOverlayEnabled(v=>!v))}>{overlayEnabled?'✓ Text on photo enabled':'＋ Write text on photo'}</button>{overlayEnabled&&<><textarea value={overlayText} onChange={e=>setOverlayText(e.target.value)} placeholder="Type your photo text…" rows={2}/><div className="mobile-options"><select value={overlaySlot} onChange={e=>setOverlaySlot(e.target.value as Slot)}>{visibleSlots.map(v=><option key={v} value={v}>{slotLabel[v]}</option>)}</select><select value={overlayColor} onChange={e=>setOverlayColor(e.target.value)}><option value="#ffffff">White text</option><option value="#111111">Black text</option><option value="#e63e50">Red text</option><option value="#188b75">Green text</option><option value="#ffdf45">Yellow text</option></select></div><label className="overlay-size-control">Text size: {overlaySize}px<input type="range" min="12" max="64" value={overlaySize} onChange={e=>setOverlaySize(Number(e.target.value))}/></label><div className="overlay-position-tools"><span>Position: {overlayX}% · {overlayY}%</span><button onClick={()=>commit(()=>{setOverlayX(50);setOverlayY(50);})}>Center text</button></div><small className="overlay-hint">Text appears on the selected photo and is included in PNG export.</small></>}</div>}
   {activeTool==='Border'&&<div className="mobile-options">{['#ffffff','#171a21','#d8d3c8','#111111','#c7d5d0'].map(v=><button className={`color-dot ${background===v?'selected':''}`} aria-label={`Set background ${v}`} style={{background:v}} onClick={()=>commit(()=>setBackground(v))}/>)}</div>}
   {activeTool==='Adjust'&&<div className="mobile-adjust-list">{visibleSlots.map(slot=><div className="mobile-adjust-item"><b>{slotLabel[slot]}</b>{photos[slot]?<GesturePad photo={photos[slot]!} transform={transforms[slot]} onStart={()=>{setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);}} onChange={next=>setTransforms(t=>({...t,[slot]:next}))}/>:<small>Choose this photo first.</small>}<button onClick={()=>commit(()=>setTransforms(t=>({...t,[slot]:blankTransform()})))}>Reset transform</button></div>)}</div>}
   {activeTool==='AI'&&<div className="mobile-options"><select value={aiSlot} onChange={e=>setAiSlot(e.target.value as Slot)}>{visibleSlots.map(v=><option value={v}>{slotLabel[v]}</option>)}</select><button disabled={!photos[aiSlot]||aiBusy} onClick={()=>removeBackground(aiSlot)}>{aiBusy?'Working…':'Remove background'}</button><button disabled={!photos[aiSlot]?.originalUrl} onClick={()=>restoreBackground(aiSlot)}>Restore</button></div>}
   {activeTool==='Settings'&&<div className="mobile-options settings-options"><input aria-label="Project name" value={projectName} onChange={e=>setProjectName(e.target.value)} placeholder="Project name"/><button onClick={undo} disabled={!history.length}>↶ Undo</button><button onClick={redo} disabled={!future.length}>↷ Redo</button><button onClick={duplicateProject}>Duplicate</button><button onClick={deleteProject}>Delete saved</button><button onClick={()=>setActiveTool('Adjust')}>Adjust photos</button></div>}
  </div>
  <nav className="mobile-dock">{['Template','Photo','Ratio','Frame','Arrow','Text','Border','Adjust','AI'].map((v,i)=><button className={activeTool===v?'active':''} onClick={()=>setActiveTool(v)}><span>{['▦','▧','◫','▣','↔','T','◩','✥','✦'][i]}</span><small>{v}</small></button>)}</nav>
  <div className="mobile-bottom-actions"><button onClick={exportImage} disabled={!ready||busy}>{busy?'Preparing…':'↓  Export PNG'}</button></div>
 </section>
 <section className="workspace legacy-workspace"><div className="section-head"><div><span className="eyebrow">01 / PROJECT</span><h2>Project workspace</h2></div><div className="inline-actions"><button className="mini" onClick={undo} disabled={!history.length}><Undo2 size={15}/>Undo</button><button className="mini" onClick={redo} disabled={!future.length}><Redo2 size={15}/>Redo</button></div></div>
 <div className="projectbar"><input aria-label="Project name" value={projectName} onChange={e=>setProjectName(e.target.value)} /><button className="mini" onClick={saveProject}><Save size={15}/>Save</button><select aria-label="Saved projects" value={saved.includes(projectName)?projectName:""} onChange={e=>e.target.value&&loadProject(e.target.value)}><option value="">Open saved project…</option>{saved.map(n=><option key={n} value={n}>{n}</option>)}</select><button className="mini" onClick={duplicateProject}>Duplicate</button><button className="mini danger-mini" onClick={deleteProject}>Delete</button></div>
 <div className="section-head"><div><span className="eyebrow">02 / YOUR PHOTOS</span><h2>Choose your moments</h2></div><button className="swap" onClick={swap} disabled={!photos.before||!photos.after}><ArrowLeftRight size={16}/> Swap</button></div>
 <div className={`upload-grid ${layout==='grid'?'four':''}`}>{visibleSlots.map(slot=><div className="upload-wrap" key={slot}><label className="upload" onClick={()=>{pasteTarget.current=slot;}} onDragOver={e=>{e.preventDefault();e.currentTarget.classList.add('drag-over');}} onDragLeave={e=>e.currentTarget.classList.remove('drag-over')} onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('drag-over');pasteTarget.current=slot;const f=e.dataTransfer.files?.[0];if(f)void choose(slot,f);}}><input type="file" accept="image/*" onChange={e=>choose(slot,e.target.files?.[0])}/>{photos[slot]?<><img src={photos[slot]!.url} alt={`${slot} preview`} style={{objectFit:'contain',background:'#101319'}}/><span className="photo-tag">{displaySlotLabel(slot)}</span><span className="change">Change photo</span></>:<><span className="upload-icon"><ImagePlus/></span><b>{slotLabel[slot]} photo</b><small>Upload · Drop · or paste</small></>}</label><button className="paste-photo" type="button" onClick={()=>void pasteFromClipboard(slot)}>Paste photo</button><button className="paste-photo" type="button" onClick={()=>capturePhoto(slot)}>Take photo</button></div>)}</div>
 <div className="section-head controls-title"><div><span className="eyebrow">03 / PRESENTATION</span><h2>Layout and style</h2></div></div>
 <div className="controls"><div className="control"><label>LAYOUT</label><div className="seg"><button className={layout==='side'?'active':''} onClick={()=>commit(()=>setLayout('side'))}><Columns2 size={13}/> Side</button><button className={layout==='stack'?'active':''} onClick={()=>commit(()=>setLayout('stack'))}>Stack</button><button className={layout==='grid'?'active':''} onClick={()=>commit(()=>setLayout('grid'))}><Grid2X2 size={13}/> 4-grid</button></div></div>
 <div className="control"><label>CANVAS RATIO</label><select value={ratio} onChange={e=>commit(()=>setRatio(e.target.value))}>{['1:1','4:3','3:4','16:9','9:16'].map(v=><option key={v}>{v}</option>)}</select></div>
 <div className="control"><label>BACKGROUND</label><div className="swatches">{['#171a21','#ffffff','#d8d3c8','#111111','#c7d5d0'].map(c=><button key={c} aria-label={`Background ${c}`} className={background===c?'chosen':''} style={{background:c}} onClick={()=>commit(()=>setBackground(c))}/>)}</div></div>
 <div className="control"><label>GAP / SPACING</label><input type="range" min="0" max="32" value={gap} onChange={e=>setGap(Number(e.target.value))} onPointerDown={()=>{setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);}}/></div></div>
 <div className="presets"><span>QUICK STYLES</span>{['Minimal','Editorial','Social','Progress'].map(p=><button key={p} onClick={()=>applyPreset(p)}>{p}</button>)}</div>
 <div className="compare-switch"><span>COMPARISON VIEW</span><div className="seg"><button className={compareMode==='side'?'active':''} onClick={()=>setCompareMode('side')}>Separate photos</button><button className={compareMode==='reveal'?'active':''} disabled={layout==='grid'} onClick={()=>setCompareMode('reveal')}>Reveal slider</button></div></div>
 <div className="section-head preview-head"><div><span className="eyebrow">04 / IMAGE ADJUSTMENTS</span><h2>Fine-tune each photo</h2></div></div>
 <div className="adjust-grid">{(layout==='grid'?slots:slots.slice(0,2)).map(slot=><div className="adjust" key={slot}><b>{slotLabel[slot]}</b>{photos[slot]?<GesturePad photo={photos[slot]!} transform={transforms[slot]} onStart={()=>{setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);}} onChange={next=>setTransforms(t=>({...t,[slot]:next}))}/>:<div className="gesture-empty">Add this photo to adjust it with touch gestures.</div>}<div className="seg"><button className={transforms[slot].fit==='cover'?'active':''} onClick={()=>commit(()=>setTransforms(t=>({...t,[slot]:{...t[slot],fit:'cover'}})))}>Fill frame</button><button className={transforms[slot].fit==='contain'?'active':''} onClick={()=>commit(()=>setTransforms(t=>({...t,[slot]:{...t[slot],fit:'contain'}})))}>Fit photo</button><button onClick={()=>commit(()=>setTransforms(t=>({...t,[slot]:blankTransform()})))}>Reset</button></div><details className="manual-adjust"><summary>Advanced manual controls</summary><label>Zoom <strong>{transforms[slot].zoom.toFixed(2)}×</strong></label><input type="range" min=".5" max="3" step=".05" value={transforms[slot].zoom} onChange={e=>setTransforms(t=>({...t,[slot]:{...t[slot],zoom:Number(e.target.value)}}))}/><label>Horizontal position <strong>{transforms[slot].x}</strong></label><input type="range" min="-100" max="100" value={transforms[slot].x} onChange={e=>setTransforms(t=>({...t,[slot]:{...t[slot],x:Number(e.target.value)}}))}/><label>Vertical position <strong>{transforms[slot].y}</strong></label><input type="range" min="-100" max="100" value={transforms[slot].y} onChange={e=>setTransforms(t=>({...t,[slot]:{...t[slot],y:Number(e.target.value)}}))}/><label>Rotation <strong>{transforms[slot].rotation}°</strong></label><input type="range" min="-180" max="180" value={transforms[slot].rotation} onChange={e=>setTransforms(t=>({...t,[slot]:{...t[slot],rotation:Number(e.target.value)}}))}/></details></div>)}</div>
 <div className="local-ai-panel"><div><span className="eyebrow">LOCAL AI TOOL</span><h3>Background removal</h3><p>Runs on this device using a locally installed MediaPipe model. No photo is uploaded.</p></div><div className="local-ai-controls"><select aria-label="Photo for background removal" value={aiSlot} onChange={e=>setAiSlot(e.target.value as Slot)}>{(layout==='grid'?slots:slots.slice(0,2)).map(slot=><option key={slot} value={slot}>{slotLabel[slot]}</option>)}</select><button className="mini" disabled={!photos[aiSlot]||aiBusy} onClick={()=>removeBackground(aiSlot)}><WandSparkles size={15}/>{aiBusy?'Processing…':'Remove background'}</button><button className="mini" disabled={!photos[aiSlot]?.originalUrl||aiBusy} onClick={()=>restoreBackground(aiSlot)}>Restore original</button></div><small className="model-note">Requires <code>public/models/selfie_segmenter.tflite</code> and <code>public/mediapipe/wasm/</code>. Model files are not bundled in this source ZIP.</small></div>
 <div className="preview-head section-head"><div><span className="eyebrow">05 / LIVE PREVIEW</span><h2>Your comparison</h2></div><label className="label-toggle"><input type="checkbox" checked={labels} onChange={e=>setLabels(e.target.checked)}/> Show labels</label></div>
 <div className={`preview ${layout} ${compareMode==='reveal'&&layout!=='grid'?'reveal-preview':''}`} style={{background,aspectRatio:String(ratioValue),height:'auto',minHeight:0,maxHeight:'none',gap:gap+'px'}}>
 {ready ? (compareMode==='reveal'&&layout!=='grid' ? <div className="reveal-stage">
  <img className="reveal-base" src={photos.before!.url} alt="Before" style={{objectFit:transforms.before.fit,transform:`translate(${transforms.before.x/2}%,${transforms.before.y/2}%) scale(${transforms.before.zoom}) rotate(${transforms.before.rotation}deg)`}}/>
  <div className="reveal-top" style={{clipPath:`inset(0 ${100-reveal}% 0 0)`}}><img src={photos.after!.url} alt="After" style={{objectFit:transforms.after.fit,transform:`translate(${transforms.after.x/2}%,${transforms.after.y/2}%) scale(${transforms.after.zoom}) rotate(${transforms.after.rotation}deg)`}}/></div>
  <div className="reveal-line" style={{left:`${reveal}%`}}><span/></div>
  {labels&&<><span className="reveal-label before-label">BEFORE</span><span className="reveal-label after-label">AFTER</span></>}
 </div> : <>{visibleSlots.map(slot=><figure key={slot}><img src={photos[slot]!.url} alt={displaySlotLabel(slot)} style={{objectFit:transforms[slot].fit,transform:`translate(${transforms[slot].x/2}%,${transforms[slot].y/2}%) scale(${transforms[slot].zoom}) rotate(${transforms[slot].rotation}deg)`}}/>{labels&&<figcaption>{displaySlotLabel(slot)}</figcaption>}{overlayEnabled&&overlayText.trim()&&overlaySlot===slot&&<span className="photo-text-overlay" style={{color:overlayColor,fontSize:`${overlaySize}px`,left:`${overlayX}%`,top:`${overlayY}%`}}
 onPointerDown={startOverlayDrag} onPointerMove={moveOverlayDrag} onPointerUp={stopOverlayDrag} onPointerCancel={stopOverlayDrag}
 role="button" aria-label="Drag text on photo" title="Drag to position text">{overlayText}</span>}</figure>)}</>)
 : <div className="empty"><b>{layout==='grid'?'Add all four photos to preview':'Add both photos to preview'}</b><small>Your composition appears here</small></div>}
 </div>
 {ready&&compareMode==='reveal'&&layout!=='grid'&&<div className="reveal-control"><label>BEFORE / AFTER REVEAL <strong>{reveal}%</strong></label><input type="range" min="0" max="100" value={reveal} onPointerDown={()=>{setHistory(h=>[...h.slice(-39),snapshot()]);setFuture([]);}} onChange={e=>setReveal(Number(e.target.value))}/></div>}
 {notice&&<div className="notice">{notice}</div>}{error&&<div className="error">{error}</div>}<div className="actions"><button className="reset" onClick={()=>{commit(()=>{setPhotos(initialPhotos);setTransforms(initialTransforms);});setError('');}}><RotateCcw size={16}/> Reset photos</button><button className="export" disabled={!ready||busy} onClick={exportImage}><Download size={17}/>{busy?'Preparing…':'Export high-resolution PNG'}</button></div></section>
 <footer>BEFORE/AFTER BY SHADAB WASEEM <span>·</span> LOCAL-FIRST</footer><canvas ref={canvasRef} className="hidden-canvas"/></main>;
}
