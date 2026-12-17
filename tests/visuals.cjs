'use strict';
// Generate the repository card entirely from Blotframe's own ticket artwork.
module.exports = async context => {
  const page = await context.newPage();
  await page.setViewportSize({width:1280,height:640});
  await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;background:#f6f7f1;font-family:Arial,sans-serif;color:#181a17}
  .dots{position:absolute;inset:0 0 0 57%;background:radial-gradient(#c5cabe 1px,transparent 1.2px) 0 0/17px 17px,#e7eae2}
  header{display:flex;align-items:center;position:absolute;top:79px;left:76px;gap:13px;font-weight:800;font-size:38px;letter-spacing:-2.1px}
  h1{font-size:74px;letter-spacing:-5px;line-height:.99;position:absolute;top:201px;left:74px;margin:0}
  p{font-size:25px;line-height:1.35;letter-spacing:-.7px;position:absolute;top:377px;left:78px;margin:0;color:#475045}
  footer{position:absolute;left:79px;bottom:79px;display:flex;align-items:center;gap:10px;font:bold 17px/1 monospace;letter-spacing:1px}
  footer:before{content:'';width:13px;height:13px;border-radius:50%;background:#f85b26}
  section{position:absolute;left:628px;top:125px;transform:rotate(-5deg);box-shadow:0 0 0 1px #0001,0 2px 5px #453d2919,0 30px 30px -11px #463e2d45}
  canvas{width:576px;height:360px;display:block}
  .proof{position:absolute;bottom:93px;left:768px;height:63px;padding:0 23px;gap:11px;display:flex;align-items:center;background:#181a17;color:white;border-radius:13px;box-shadow:0 12px 24px #20282027;font-size:20px;font-weight:650;letter-spacing:-.5px}
  </style><div class="dots"></div>
  <header><svg width="45" height="45" viewBox="0 0 40 40"><path d="M2 15V4h11m14 0h11v11m0 10v11H27m-14 0H2V25" fill="none" stroke="currentColor" stroke-width="4"/><path d="M5 16 35 11v13L5 29Z" fill="#fa5425"/></svg>Blotframe</header>
  <h1>Share the shot.<br>Hide the details.</h1>
  <p>Redact screenshots offline.<br>Check the pixels in your PNG.</p>
  <footer>ONE HTML FILE</footer>
  <section><canvas></canvas></section>
  <div class="proof"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#b8ef93" stroke-width="2.6"><path d="M3 12l6 6L21 5"/></svg>106,032 covered pixels checked</div>
  </html>`);
  await page.addScriptTag({path:'src/ticket.js'});
  await page.evaluate(()=>{
    const canvas=document.querySelector('canvas');
    const masks=ticket(canvas);
    const draw=canvas.getContext('2d');
    for(const m of masks){draw.fillStyle='#141513';draw.fillRect(m.x,m.y,m.w,m.h);}
  });
  await page.screenshot({path:'docs/social.jpg',quality:94});
  await page.close();
};
