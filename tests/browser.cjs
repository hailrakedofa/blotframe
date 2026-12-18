'use strict';
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const fs = require('node:fs/promises');
const { crc32 } = require('node:zlib');

const app = pathToFileURL(resolve(process.env.BLOTFRAME_HTML || 'Blotframe.html')).href;
const artwork = process.argv.includes('--artwork');
let checks = 0, scans = 0, downloads = 0, layouts = 0;
function eq(actual, expected, label) { assert.deepEqual(actual,expected,label); checks++; }
function ok(value, label) { assert.ok(value,label); checks++; }
const chunk = (tag, bytes) => {
  const a = Buffer.alloc(bytes.length + 12);
  a.writeUInt32BE(bytes.length); a.write(tag,4); bytes.copy(a,8);
  a.writeUInt32BE(crc32(a.subarray(4,-4)),a.length-4);
  return a;
};
const needle = 'FICTIONAL-CLIENT-SHOULD-NOT-SURVIVE';
function fixture() {
  const png = new PNG({ width:352, height:180 });
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const i = 4 * (y * png.width + x);
    png.data.set([x % 251, y, (x+y)%199, y < 14 ? 0 : 255], i);
  }
  const plain = PNG.sync.write(png);
  const bytes = Buffer.concat([plain.subarray(0,33),chunk('tEXt', Buffer.from('Comment\0'+needle)),plain.subarray(33)]);
  return { file:{ name:needle+'.png', mimeType:'image/png', buffer:bytes }, png };
}
function decodeOutput(buffer) {
  let offset = 8, tags = [];
  while (offset + 12 <= buffer.length) {
    const n = buffer.readUInt32BE(offset);
    tags.push(buffer.toString('ascii', offset+4, offset+8));
    offset += 12 + n;
  }
  eq(offset,buffer.length,'No trailing bytes');
  eq(tags[0],'IHDR'); eq(tags.at(-1),'IEND');
  ok(tags.length >= 3 && tags.slice(1,-1).every(t=>t==='IDAT'),'No ancillary chunks');
  ok(!buffer.includes(Buffer.from(needle)),'No embedded metadata marker');
  return PNG.sync.read(buffer,{ checkCRC:true });
}
function pixel(png,x,y) {
  const i = (y*png.width+x)*4;
  return Array.from(png.data.subarray(i,i+4));
}
function inclusiveAudit(output, input, crop, masks) {
  eq([output.width,output.height],[crop.w,crop.h]);
  let total = 0;
  const expected = Buffer.alloc(output.data.length);
  for (let y=0;y<crop.h;y++) for(let x=0;x<crop.w;x++){
    const sx=x+crop.x, sy=y+crop.y;
    const found = masks.findLast(m => sx>=m.x && sy>=m.y && sx<m.x+m.w && sy<m.y+m.h);
    const rgba = pixel(input,sx,sy);
    if (found) total++;
    expected.set(found ? found.white ? [255,255,255,255] : [20,21,19,255] :
      rgba[3] ? rgba : [255,255,255,255],4*(y*crop.w+x));
  }
  ok(output.data.equals(expected), 'All pixels agree with independent crop, alpha and mask calculation');
  return total;
}
async function main() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),
    headless:true
  });
  const requests=[], errors=[];
  try {
    const context = await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1440,height:900},hasTouch:true,reducedMotion:'reduce'});
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('request',r => { if (/^(https?|wss?):/.test(r.url())) requests.push(r.url()); });
    page.on('pageerror',e => errors.push(e.message));
    page.on('console',m => { if (m.type()==='error') errors.push(m.text().slice(0,180)); });
    const click = id => page.locator('#'+id).click();
    const txt = id => page.locator('#'+id).innerText();
    const visible = id => page.locator('#'+id).isVisible();
    const wait = id => page.locator('#'+id).waitFor({state:'visible'});
    const press = key => page.keyboard.press(key);
    const expectCount = async count => eq(await txt('count'),String(count),'Mask count');
    const stable = () => page.evaluate(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const focus = async id => page.locator('#'+id).focus();
    const home = async () => {
      await page.goto(app); await wait('frame'); await stable();
      await expectCount(3);
    };
    const scan = async label => {
      if (!await page.evaluate(() => !!window.axe)) await page.evaluate(await fs.readFile(require.resolve('axe-core/axe.min.js'),'utf8'));
      const violations = await page.evaluate(async () => (await window.axe.run(document,{
        runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']
      })).violations.map(v=>v.id+':'+v.nodes.map(n=>n.target.join(' ')).join(', ')));
      eq(violations,[],label+': '+violations.join(' / ')); scans++;
    };
    const review = async () => {
      await click('export'); await wait('review'); await stable();
      ok(await page.locator('#result').evaluate(e=>e.complete && e.naturalWidth>0),'Review decodes');
    };
    const downloadPng = async () => {
      const pending = page.waitForEvent('download'); await click('save');
      const download = await pending;
      eq(download.suggestedFilename(),'blotframe.png');
      const bytes = await fs.readFile(await download.path());
      downloads++;
      return bytes;
    };
    const save = async () => {
      const png = decodeOutput(await downloadPng());
      await click('review .icon.close'); await stable();
      return png;
    };
    async function field(id,n) {
      const input = page.locator('#'+id);
      await input.fill(String(n)); await input.press('Enter');
      eq(await input.inputValue(),String(n),id+' coordinate');
    }
    const rect = async r => {
      for (const key of ['w','h','x','y']) await field(key,r[key]);
    };
    async function drag(a,b){
      const box = await page.locator('#frame').boundingBox();
      const pt = pair => [box.x+box.width*pair[0],box.y+box.height*pair[1]];
      await page.mouse.move(...pt(a)); await page.mouse.down(); await page.mouse.move(...pt(b),{steps:6});
      await page.mouse.up(); await stable();
    }
    const source = fixture();
    const load = async (file, replace=false) => {
      await page.setInputFiles('#file',file);
      if (replace) { await wait('discard'); await click('confirm'); }
      await page.waitForFunction(()=>document.getElementById('count').textContent==='0'&&!document.getElementById('page').inert);
      await stable();
    };
    const coordinates = () => page.evaluate(()=>Object.fromEntries(['x','y','w','h'].map(k=>[k,Number(document.getElementById(k).value)])));
    const previewFits = () => page.locator('.preview').evaluate(e=>e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1);
    const maskOptions = () => page.locator('#reviewMask option').allTextContents();
    const chooseMask = label => page.getByLabel('Jump to mask', {exact:true}).selectOption({label});
    const checkJump = async ([x,y,w,h], label) => {
      const p = await page.locator('.preview').evaluate(el => {
        const img=el.firstElementChild, frame=el.getBoundingClientRect(), shown=img.getBoundingClientRect();
        return {
          x:el.scrollLeft, y:el.scrollTop, width:el.clientWidth, height:el.clientHeight,
          scrollWidth:el.scrollWidth, scrollHeight:el.scrollHeight,
          imageWidth:img.naturalWidth, imageHeight:img.naturalHeight,
          actualWidth:shown.width, actualHeight:shown.height,
          imageX:shown.x-frame.x-el.clientLeft, imageY:shown.y-frame.y-el.clientTop
        };
      });
      eq([p.actualWidth,p.actualHeight],[p.imageWidth,p.imageHeight],label+' uses decoded native-size pixels');
      const expected = (at, size, view, total) => Math.max(0, Math.min(total-view, Math.round(at+size/2-view/2)));
      ok(Math.abs(p.x-expected(x,w,p.width,p.scrollWidth)) <= 1 &&
         Math.abs(p.y-expected(y,h,p.height,p.scrollHeight)) <= 1, label+' centers or clamps to the saved frame');
      ok(Math.abs(p.imageX+p.x) <= 1 && Math.abs(p.imageY+p.y) <= 1, label+' image origin is reachable');
      const shownX=p.imageX+x+w/2, shownY=p.imageY+y+h/2;
      ok(shownX >= 0 && shownX <= p.width && shownY >= 0 && shownY <= p.height, label+' midpoint is visible');
      const scrollHint = w > p.width || h > p.height ? ' Scroll within the preview to see every edge.' : '';
      eq(await txt('reviewFocus'),label+' · '+w+' × '+h+' px in the saved frame.'+scrollHint);
      eq(await txt('actual'),'Fit preview');
    };

    await home();
    eq(await page.title(),'Blotframe · Offline screenshot redaction');
    eq(await txt('size'),'1440 × 900');
    await scan('sample');
    if (artwork) {
      await fs.mkdir('docs',{recursive:true});
      await page.screenshot({path:'docs/workspace.jpg',quality:92,fullPage:true});
    }
    const digest = () => page.locator('#picture').evaluate(el=>el.toDataURL());
    const masked = await digest();
    await page.keyboard.down('b'); ok(await visible('revealed'));
    ok(await digest()!==masked,'The before view shows the fictional guest details');
    await page.keyboard.up('b'); eq(await digest()===masked,true,'Release restores cover');
    await page.locator('#reveal').hover(); await page.mouse.down(); ok(await visible('revealed'));
    await page.mouse.move(2,2); await page.mouse.up(); ok(!await visible('revealed'));
    await page.keyboard.down('b'); await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    ok(!await visible('revealed'),'Blur restores coverage'); await page.keyboard.up('b');
    await review(); await scan('review'); ok(await previewFits());
    eq(await txt('coverage'),'106,032 covered pixels checked');
    await click('actual'); ok(!await previewFits()); await click('actual'); ok(await previewFits());
    eq(await maskOptions(),['Choose a mask','Guest name','Email address','Ticket code']);
    ok(await page.isDisabled('#inspectMask'));
    const beforeJump = await downloadPng();
    if (process.env.BLOTFRAME_BASELINE_PNG) {
      ok(beforeJump.equals(await fs.readFile(process.env.BLOTFRAME_BASELINE_PNG)), 'Unchanged PNG bytes compared to main');
    }
    await chooseMask('Ticket code');
    ok(await previewFits(),'Changing the selection does not yank the preview');
    await focus('inspectMask'); await press('Enter');
    await checkJump([953,711,432,143],'Ticket code');
    eq(await page.evaluate(()=>document.activeElement.id),'inspectMask','Keyboard keeps the activated control focused');
    await page.locator('.preview').evaluate(e=>{e.scrollTop=0;e.scrollLeft=0;});
    await click('inspectMask'); await checkJump([953,711,432,143],'Ticket code');
    await chooseMask('Guest name'); await click('inspectMask'); await checkJump([953,230,273,64],'Guest name');
    await click('actual'); ok(await previewFits()); eq(await txt('reviewFocus'),'');
    const afterJump = await downloadPng();
    ok(beforeJump.equals(afterJump),'Mask navigation cannot change the verified download');
    const demo = decodeOutput(afterJump);
    await press('Escape'); await stable();
    eq([demo.width,demo.height],[1440,900]);
    for(const [x,y,w,h] of [[953,230,273,64],[953,381,432,62],[953,711,432,143]]){
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
        const p=(j*1440+i)*4;
        if(demo.data.readUInt32BE(p)!==0x141513ff) throw new Error('Sample mask mismatch');
      }
      checks++;
    }
    await click('help'); await scan('help'); await press('Escape');
    await click('select2'); await scan('selected');
    await press('Shift+ArrowLeft'); eq((await coordinates()).x,943);
    await press('Alt+ArrowDown'); eq((await coordinates()).h,63);
    await press('Delete'); await expectCount(2);
    await press('Control+z'); await expectCount(3);
    await press('Control+Shift+z'); await expectCount(2);
    await click('undo'); await expectCount(3);
    await click('white'); await drag([.42,.22],[.15,.08]); await expectCount(4);
    await click('select4'); const r = await coordinates();
    ok(r.w>380&&r.w<405&&r.h>119&&r.h<132,'Reverse drag sizes');
    await drag([.26,.15],[.30,.21]); const moved = await coordinates();
    ok(moved.x>r.x && moved.y>r.y,'Move selection');
    await drag([(moved.x+moved.w)/1440,(moved.y+moved.h)/900],[.56,.33]);
    ok((await coordinates()).w>moved.w,'Resize from a corner');
    await click('mask');
    const frame=await page.locator('#frame').boundingBox();
    await page.mouse.move(frame.x+25,frame.y+20); await page.mouse.down();
    await page.mouse.move(frame.x+130,frame.y+60); await press('Escape'); await page.mouse.up(); await expectCount(4);
    await click('crop'); await drag([.08,.10],[.63,.84]); await click('done');
    ok((await txt('outSize'))!=='1440 × 900 px'); await click('resetCrop');
    eq(await txt('outSize'),'1440 × 900 px');
    await click('zoomActual'); eq(await txt('zoomActual'),'100%');
    await press('+'); eq(await txt('zoomActual'),'142%'); await click('zoomOut');
    await press('0'); ok(parseInt(await txt('zoomActual'))<100);
    await click('clear'); await scan('clear dialog'); await click('discard .close'); await expectCount(4);
    await click('clear'); await click('confirm'); await wait('empty'); await expectCount(0);
    ok(await page.isDisabled('#export')); await scan('empty'); await click('try'); await expectCount(3);
    console.log('Sample, preview, keyboard, pointer, history and clear passed.');

    const chooser = page.waitForEvent('filechooser'); await click('open'); await (await chooser).setFiles(source.file);
    await page.waitForFunction(()=>document.getElementById('fileType').textContent==='PNG'); await expectCount(0);
    eq(await txt('size'),'352 × 180'); ok(!(await page.locator('body').innerText()).includes(needle),'Source name omitted');
    ok(await page.isDisabled('#undo'),'History cannot recover the last image');
    await review(); eq(await txt('coverage'),'No masks in frame');
    ok(!await visible('reviewJump'),'No empty mask picker on an unmasked image');
    inclusiveAudit(await save(),source.png,{x:0,y:0,w:352,h:180},[]);
    const masks=[{x:39,y:8,w:125,h:105},{x:96,y:25,w:117,h:70,white:true},{x:317,y:90,w:20,h:50}];
    for (const m of masks) {
      await click('add'); await rect(m); await click(m.white?'white':'black'); await click('done');
    }
    await expectCount(3);
    const crop={x:62,y:3,w:204,h:163};
    await click('crop'); await rect(crop); await scan('crop'); await click('done');
    eq(await txt('outSize'),'204 × 163 px');
    ok((await txt('select3')).includes('Outside crop'));
    await review();
    const reports = await txt('coverage');
    eq(await maskOptions(),['Choose a mask','Mask 01','Mask 02'],'Skip masks entirely outside the crop');
    eq(await page.inputValue('#reviewMask'),'','A new review has no stale selection');
    await chooseMask('Mask 01'); await click('inspectMask');
    await checkJump([0,5,102,105],'Mask 01');
    const n = inclusiveAudit(await save(),source.png,crop,masks);
    eq(reports,n.toLocaleString('en-US')+' covered pixels checked','Overlapping fills counted once');
    await click('resetCrop'); await review();
    eq(await maskOptions(),['Choose a mask','Mask 01','Mask 02','Mask 03'],'Reset crop restores navigation to all masks');
    ok(await page.isDisabled('#inspectMask'),'Opening a new review clears the previous mask');
    inclusiveAudit(await save(),source.png,{x:0,y:0,w:352,h:180},masks);
    await page.setInputFiles('#file',source.file); await wait('discard'); await press('Escape'); await expectCount(3);
    await page.setInputFiles('#file',{name:'unsafe.png',mimeType:'image/png',buffer:Buffer.from('<svg><image href="https://example.invalid/test"/></svg>')});
    await page.waitForFunction(()=>document.querySelector('#toast').innerText.includes('still PNG'));
    await expectCount(3); eq(await txt('size'),'352 × 180');
    await page.setInputFiles('#file',{name:'bad.png',mimeType:'image/png',buffer:source.file.buffer.subarray(0,41)});
    await page.waitForFunction(()=>document.querySelector('#toast').innerText.includes('damaged'));
    await expectCount(3);
    console.log('Independent all-pixel, overlap, outside-crop, metadata, transparency and bad-input checks passed.');

    for(const type of ['jpeg','webp']){
      const encoded = await page.evaluate(type=>{
        const c=document.createElement('canvas'); c.width=170; c.height=117;
        const ctx=c.getContext('2d'); ctx.fillStyle='#345678';ctx.fillRect(0,0,170,117);
        return c.toDataURL('image/'+type).split(',')[1];
      },type);
      const file = {name:'test.'+type,mimeType:'image/'+type,buffer:Buffer.from(encoded,'base64')};
      if(type==='jpeg'){
        // Little-endian EXIF orientation=6: container is 170 x 117, rendered image 117 x 170.
        const app1=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
        file.buffer=Buffer.concat([file.buffer.subarray(0,2),app1,file.buffer.subarray(2)]);
      }
      await load(file,true);
      eq(await txt('fileType'),type.toUpperCase());
      eq(await txt('size'),type==='jpeg'?'117 × 170':'170 × 117');
      await click('add'); await review();
      const out=await save();eq([out.width,out.height],type==='jpeg'?[117,170]:[170,117]);
      ok(pixel(out,0,0)[3]===255);
    }
    for(const method of ['drop','paste']){
      const data=await page.evaluateHandle(b64=>{
        const dt=new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'dropped.png',{type:'image/png'}));
        return dt;
      },source.file.buffer.toString('base64'));
      if(method==='drop') await page.dispatchEvent('#frame','drop',{dataTransfer:data});
      else await page.evaluate(clipboardData=>document.dispatchEvent(new ClipboardEvent('paste',{clipboardData,cancelable:true})),data);
      await wait('discard'); await click('confirm'); await wait('frame'); await stable();
      eq(await txt('size'),'352 × 180'); await expectCount(0); await data.dispose();
    }
    console.log('Oriented JPEG, WebP, drop and paste passed.');

    for(const width of [320,360,385,390,430,600,601,768,850,851,910,1010,1024,1151,1280,1440,1920]) {
      await page.setViewportSize({width,height:width<600?810:820});
      await home();
      const inspect = async state=>{
        await stable();
        const overflow = await page.evaluate(()=>[document.documentElement.scrollWidth-window.innerWidth,
          ...[...document.querySelectorAll('.bar,.statusbar,.sideTop,.sideFoot,.tools,.history,.grid,dialog[open]')].map(e=>e.scrollWidth-e.clientWidth)]);
        ok(overflow.every(n=>n<=1),width+' '+state+': '+overflow.join(','));
        layouts++;
      };
      await inspect('initial');
      await click('select2'); await inspect('selection');
      await click('crop'); await inspect('crop');
      await click('done'); await review(); await inspect('review'); ok(await previewFits(),'Preview fits at '+width);
      if ([320,390,768,1024].includes(width)) { await scan(width+' review'); }
      await chooseMask('Ticket code'); await click('inspectMask');
      await checkJump([953,711,432,143],'Ticket code');
      await inspect('review jump');
      if ([320,768].includes(width)) { await scan(width+' review jump'); }
      await press('Escape');
      if ([320,390,768,1024].includes(width)) { await scan(width+' editor'); }
    }

    await page.setViewportSize({width:390,height:844}); await home();
    const cdp = await context.newCDPSession(page);
    const f=await page.locator('#frame').boundingBox();
    const touch = (type,x,y) => cdp.send('Input.dispatchTouchEvent',{ type,touchPoints:x?[{x:f.x+f.width*x,y:f.y+f.height*y,id:1}]:[] });
    await touch('touchStart',.13,.1); await touch('touchMove',.3,.25); await touch('touchEnd');
    await expectCount(4);
    await touch('touchStart',.1,.4); await touch('touchMove',.3,.68); await touch('touchCancel');
    await expectCount(4); await page.locator('#undo').tap(); await expectCount(3);
    await page.locator('#redo').tap(); await expectCount(4);
    await review(); await chooseMask('Ticket code');
    await page.locator('#inspectMask').tap(); await checkJump([953,711,432,143],'Ticket code');
    await save();
    await page.setViewportSize({width:320,height:520}); await home();
    await click('crop'); await rect({x:820,y:350,w:550,h:480}); await click('done');
    await review();
    eq(await maskOptions(),['Choose a mask','Email address','Ticket code']);
    await chooseMask('Ticket code'); await click('inspectMask');
    await checkJump([133,361,417,119],'Ticket code');
    ok(await page.locator('#save').isEnabled(),'Saving remains available in a short mobile dialog');
    const mobileCrop = await save();
    eq([mobileCrop.width,mobileCrop.height],[550,480]);
    eq(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    eq(requests,[],'Application requested a network resource');
    eq(errors,[],'Browser errors');
    console.log('Touch simulation, responsive layouts and offline checks passed.');
    if(artwork) await require('./visuals.cjs')(context);
    console.log(JSON.stringify({chromium:browser.version(),checks,downloads,layouts,axeScans:scans,externalRequests:requests.length}));
  } finally { await browser.close(); }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
