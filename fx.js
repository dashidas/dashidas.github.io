/* DAS HIDAS – animated background
   A small WebGL shader that makes the background texture flow, with grain and
   trails. The cover, title and links are ordinary page elements on top of it.
   If WebGL is missing or "reduce motion" is on, the static bg.jpg stays. */
(function () {
  'use strict';
  var root = document.documentElement;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var coverEl = document.querySelector('.cover');
  var canvas = document.getElementById('fx');
  var gl = null;
  try {
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  } catch (err) { gl = null; }
  if (!gl) return;

  // pointer lens (desktop) and a ripple when a link is pressed
  var s = { ptrOn: 0, ptrTarget: 0, px: 0, py: 0, waveX: 0, waveY: 0, waveT: -10, waveAmp: 0 };
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    s.px = e.clientX; s.py = e.clientY; s.ptrTarget = 1;
  }, { passive: true });
  document.addEventListener('pointerleave', function () { s.ptrTarget = 0; });
  [].forEach.call(document.querySelectorAll('.btn, .video'), function (el) {
    el.addEventListener('pointerdown', function () {
      var r = el.getBoundingClientRect();
      s.waveX = r.left + r.width / 2; s.waveY = r.top + r.height / 2;
      s.waveAmp = 0.7; s.waveT = performance.now() / 1000;
    });
  });

  var NOISE = [
    'float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}',
    'float fbm(vec2 p){float a=.5,v=0.;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+17.1;a*=.5;}return v;}'
  ].join('\n');

  var VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

  var SCENE = [
    'precision highp float;',
    'uniform sampler2D uCover,uBg,uPrev;',
    'uniform vec2 uRes,uPtr;uniform vec4 uRect;uniform vec4 uWave;',
    'uniform float uTime,uPtrOn;',
    NOISE,
    'mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}',
    'float mirror(float x){return abs(fract(x*.5)*2.-1.);}',
    'void main(){',
    ' vec2 frag=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);',   // top-left origin, px
    ' float S=uRect.z;float t=uTime;',
    ' vec2 cc=uRect.xy+uRect.zw*.5;',                            // cover centre
    ' vec2 mc=vec2(cc.x,max(cc.y,uRes.y*.32));',                 // pattern centre stays on screen
    ' vec2 m=(frag-mc)/S;',
    ' vec2 flow=vec2(fbm(m*1.3+vec2(0.,t*.05)),fbm(m*1.3+vec2(5.2,-t*.06)))-.5;',
    // ripple from a pressed link
    ' vec2 wd=(frag-uWave.xy)/S;float wr=length(wd);',
    ' float wv=exp(-pow((wr-uWave.z*1.3)*5.,2.))*exp(-uWave.z*1.1)*uWave.w;',
    ' vec2 wdisp=normalize(wd+1e-5)*wv*.13;',
    // pointer lens
    ' vec2 pd=(frag-uPtr)/S;float pl=exp(-dot(pd,pd)*10.)*uPtrOn;',
    ' vec2 pdisp=-pd*pl*.45+flow*pl*.08;',
    // warped texture + smoke
    ' vec2 bq=m*.42+flow*.22+wdisp+pdisp*.5;',
    ' float col=texture2D(uBg,vec2(mirror(bq.x+.5),mirror(bq.y+.5))).r*2.2;',
    ' float smoke=fbm(m*1.7+flow*2.+vec2(t*.02,-t*.03));',
    ' col+=pow(smoke,3.)*.22;',
    // faint kaleidoscope built from the cover
    ' vec2 mm=m+wdisp+pdisp*.6;float r=length(mm);float a=atan(mm.y,mm.x);',
    ' float seg=3.14159/4.;',
    ' a=abs(mod(a+t*.04,seg*2.)-seg)/seg;',
    ' float depth=log(r+.02)*.55-t*.05;',
    ' vec2 muv=vec2(.5+(a-.5)*.62+flow.x*.05,.15+mirror(depth*1.2)*.6);',
    ' float mand=pow(texture2D(uCover,muv).r,1.4)*smoothstep(.38,.85,r)*.16;',
    ' col+=mand*(.55+.45*sin(depth*9.+t*.4));',
    // feedback trails
    ' vec2 g=gl_FragCoord.xy;vec2 gc=vec2(mc.x,uRes.y-mc.y);',
    ' vec2 d=rot(.004)*(g-gc)*.99+flow*S*.004+wdisp*S*.3;',
    ' float prev=texture2D(uPrev,(gc+d)/uRes).r;',
    ' col=max(col,prev*.905-.004);',
    ' gl_FragColor=vec4(vec3(col),1.);',
    '}'
  ].join('\n');

  var POST = [
    'precision highp float;',
    'uniform sampler2D uScene;uniform vec2 uRes;uniform float uTime;',
    NOISE,
    'void main(){',
    ' vec2 uv=gl_FragCoord.xy/uRes;',
    ' float c=texture2D(uScene,uv).r;',
    ' c+=(hash(gl_FragCoord.xy+fract(uTime)*311.)-.5)*.085;',
    ' c*=1.-.6*pow(length((uv-.5)*vec2(1.,1.15))*1.25,2.2);',
    ' c*=.97+.03*sin(uTime*11.)*sin(uTime*2.3);',
    ' gl_FragColor=vec4(vec3(max(c,0.))*vec3(1.,.995,.985),1.);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  function program(fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  function tex(img) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return t;
  }
  function load(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = rej;
      im.src = src;
    });
  }

  var scene, post, fbo = [], W = 0, H = 0, lastCssW = 0, lastCssH = 0, scale = 1;

  function sizeBuffers() {
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    // ignore the small height changes caused by mobile browser bars
    if (cw === lastCssW && Math.abs(ch - lastCssH) < 160 && W) return;
    lastCssW = cw; lastCssH = ch;
    scale = Math.min(window.devicePixelRatio || 1, 1.5);
    scale = Math.min(scale, 1500 / Math.max(cw, ch));
    W = Math.max(2, Math.round(cw * scale)); H = Math.max(2, Math.round(ch * scale));
    canvas.width = W; canvas.height = H;
    fbo.forEach(function (f) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.f); });
    fbo = [0, 1].map(function () {
      var t = tex(null);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      var f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t: t, f: f };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
  }

  var running = false, raf = 0, t0 = performance.now(), texCover = null, texBg = null;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    sizeBuffers();
    var t = (now - t0) / 1000;
    var k = W / canvas.clientWidth;
    var r = coverEl.getBoundingClientRect();
    s.ptrOn += (s.ptrTarget - s.ptrOn) * 0.06;

    // pass 1: background + trails into fbo[0], reading fbo[1]
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0].f);
    gl.useProgram(scene.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texCover);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texBg);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, fbo[1].t);
    var u = scene.u;
    gl.uniform1i(u.uCover, 0); gl.uniform1i(u.uBg, 1); gl.uniform1i(u.uPrev, 2);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform4f(u.uRect, r.left * k, r.top * k, r.width * k, r.height * k);
    gl.uniform2f(u.uPtr, s.px * k, s.py * k);
    gl.uniform4f(u.uWave, s.waveX * k, s.waveY * k, now / 1000 - s.waveT, s.waveAmp);
    gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPtrOn, s.ptrOn);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // pass 2: grain and vignette to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(post.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fbo[0].t);
    gl.uniform1i(post.u.uScene, 0); gl.uniform2f(post.u.uRes, W, H);
    gl.uniform1f(post.u.uTime, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    fbo.reverse();
  }
  function start() { if (!running) { running = true; raf = requestAnimationFrame(frame); } }
  function stop() { running = false; cancelAnimationFrame(raf); }
  function giveUp() { stop(); texCover = null; root.classList.remove('gl-on'); }

  Promise.all([load(coverEl.currentSrc || coverEl.src), load(document.body.getAttribute('data-bg'))])
    .then(function (imgs) {
      scene = program(SCENE); post = program(POST);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      texCover = tex(imgs[0]); texBg = tex(imgs[1]);
      sizeBuffers();
      start();
      root.classList.add('gl-on');
      window.__fxGL = true;
    })
    .catch(function (err) {
      if (window.console) console.warn('Das Hidas: animated background unavailable, using the static one.', err);
      giveUp();
    });

  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else if (texCover) start(); });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); giveUp(); });
})();
