// Display-only WebGL meshes. No synth engine, device controls or external libraries.
(() => {
  const sub = (a,b) => a.map((v,i)=>v-b[i]);
  const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0);
  const norm = a => a.map(v=>v/Math.hypot(...a));
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  function mul(a,b) {
    const o = new Float32Array(16);
    for(let i=0;i<4;i++) for(let j=0;j<4;j++) for(let k=0;k<4;k++) o[i*4+j]+=a[k*4+j]*b[i*4+k];
    return o;
  }
  function look(e) {
    const z=norm(e),x=norm(cross([0,1,0],z)),y=cross(z,x);
    return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,e),-dot(y,e),-dot(z,e),1]);
  }
  const vertexSource = `#version 300 es
    layout(location=0) in vec2 xz;layout(location=1) in float height;layout(location=2) in vec3 n;
    uniform mat4 vp;out vec3 wn,wp;
    void main(){vec3 p=vec3(xz.x,height,xz.y);wn=n;wp=p;gl_Position=vp*vec4(p,1.);}`;
  const fragmentSource = `#version 300 es
    precision highp float;in vec3 wn,wp;uniform vec3 col,eye;
    uniform float metal;uniform int mode;uniform sampler2D tex;uniform vec4 rect;out vec4 o;
    void main(){
      if(mode==1){vec2 uv=vec2((wp.x-rect.x)/rect.z,(wp.z-rect.y)/rect.w);vec4 t=texture(tex,uv);if(t.a<.1)discard;o=t;return;}
      vec3 N=normalize(wn),V=normalize(eye-wp);if(dot(N,V)<0.)N=-N;
      vec3 L=normalize(vec3(-.5,1.,.6)),F=normalize(vec3(.8,.45,-.5));
      float d=max(dot(N,L),0.),f=max(dot(N,F),0.),sky=.5+.5*N.y;
      float s=pow(max(dot(N,normalize(L+V)),0.),70.);
      float back=max(dot(N,normalize(vec3(-.4,-1.,-.6))),0.),rim=pow(1.-max(dot(N,V),0.),3.);
      vec3 c=col*(.24+.55*d+.25*f+.22*sky+.5*back)+mix(vec3(.12),col,metal)*s*.55+vec3(.025)*rim;
      o=vec4(pow(c,vec3(1./2.2)),1.);
    }`;

  class Viewer {
    constructor(element) {
      this.el=element;
      this.canvas=element.querySelector('canvas');
      this.status=element.querySelector('.viewer-status');
      this.tools=element.querySelector('.viewer-tools');
      this.points=new Map();
      this.azimuth=0; this.elevation=65*Math.PI/180; this.zoom=1;
      this.pending=0; this.ready=false; this.visible=false; this.lost=false;
      this.tools.addEventListener('click', e => {
        const action=e.target.closest('button')?.dataset.view;
        if(!action) return;
        if(action==='in') this.zoomBy(1.2);
        else if(action==='out') this.zoomBy(1/1.2);
        else {
          this.azimuth=action==='back'?Math.PI:0;
          this.elevation=(action==='under'?-65:action==='back'?20:65)*Math.PI/180;
          this.zoom=1; this.queue();
        }
      });
      this.canvas.addEventListener('pointerdown', e => {
        if(e.pointerType==='mouse' && e.button!==0) return;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.focus({preventScroll:true});
        this.points.set(e.pointerId,[e.clientX,e.clientY]);
        this.canvas.classList.add('dragging');
      });
      this.canvas.addEventListener('pointermove', e => {
        const old=this.points.get(e.pointerId);
        if(!old) return;
        const next=[e.clientX,e.clientY];
        if(this.points.size===2) {
          const other=[...this.points.entries()].find(([id])=>id!==e.pointerId)[1];
          const before=Math.hypot(...sub(old,other)),after=Math.hypot(...sub(next,other));
          if(before>8 && after>8) this.zoomBy(after/before);
        } else {
          this.azimuth-=(next[0]-old[0])*.009;
          this.elevation=Math.max(-1.55,Math.min(1.55,this.elevation+(next[1]-old[1])*.009));
          this.queue();
        }
        this.points.set(e.pointerId,next);
      });
      const release=e=>{
        this.points.delete(e.pointerId);
        if(!this.points.size) this.canvas.classList.remove('dragging');
      };
      for(const event of ['pointerup','pointercancel','lostpointercapture']) this.canvas.addEventListener(event,release);
      this.canvas.addEventListener('wheel',e=>{
        e.preventDefault();this.zoomBy(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.002));
      },{passive:false});
      this.canvas.addEventListener('keydown',e=>{
        if(e.ctrlKey || e.metaKey || e.altKey) return;
        const actions={ArrowLeft:()=>this.azimuth-=.15,ArrowRight:()=>this.azimuth+=.15,
          ArrowUp:()=>this.elevation=Math.min(1.55,this.elevation+.15),
          ArrowDown:()=>this.elevation=Math.max(-1.55,this.elevation-.15),
          '+':()=>this.zoomBy(1.2),'=':()=>this.zoomBy(1.2),'-':()=>this.zoomBy(1/1.2),
          Home:()=>{this.azimuth=0;this.elevation=65*Math.PI/180;this.zoom=1;}};
        if(actions[e.key]){e.preventDefault();actions[e.key]();this.queue();}
      });
      this.canvas.addEventListener('webglcontextlost',e=>{
        e.preventDefault();this.lost=true;this.ready=false;
        this.el.classList.remove('viewer-ready');this.tools.hidden=true;
        this.status.textContent='3D paused. Restoring view…';
      });
      this.canvas.addEventListener('webglcontextrestored',()=>{
        this.lost=false;this.loading=false;this.start();
      });
      new ResizeObserver(()=>this.queue()).observe(this.el);
    }
    zoomBy(factor){this.zoom=Math.max(.65,Math.min(2.5,this.zoom*factor));this.queue();}
    queue(){
      if(!this.ready || !this.visible || this.lost || document.hidden || this.pending) return;
      this.pending=requestAnimationFrame(()=>{this.pending=0;this.draw();});
    }
    async start() {
      if(this.loading || this.ready || this.lost) return;
      this.loading=true;this.status.textContent='Loading 3D…';
      try {
        const gl=this.canvas.getContext('webgl2',{alpha:false,antialias:true});
        if(!gl || !('DecompressionStream' in window)) throw Error('unavailable');
        this.gl=gl;
        if(!this.data) {
          const response=await fetch(this.el.dataset.mesh);
          if(!response.ok) throw Error('mesh');
          const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
          this.data=await new Response(stream).arrayBuffer();
        }
        const data=this.data,view=new DataView(data),length=view.getUint32(4,true);
        if(new TextDecoder().decode(new Uint8Array(data,0,4))!=='H3D1') throw Error('format');
        const header=JSON.parse(new TextDecoder().decode(new Uint8Array(data,8,length)));
        this.groups=header.groups;
        const compile=(type,source)=>{
          const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
          if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error('shader');
          return shader;
        };
        const program=gl.createProgram();
        const shaders=[compile(gl.VERTEX_SHADER,vertexSource),compile(gl.FRAGMENT_SHADER,fragmentSource)];
        shaders.forEach(s=>gl.attachShader(program,s));gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('program');
        shaders.forEach(s=>gl.deleteShader(s));gl.useProgram(program);this.program=program;
        this.uniforms=Object.fromEntries(['vp','col','eye','metal','mode','tex','rect'].map(k=>[k,gl.getUniformLocation(program,k)]));
        this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(data,8+length,header.vertexBytes),gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.SHORT,true,12,0);
        gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,1,gl.FLOAT,false,12,4);
        gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,3,gl.BYTE,true,12,8);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint8Array(data,8+length+header.vertexBytes),gl.STATIC_DRAW);
        this.textures={};
        for(const name of new Set(header.groups.map(g=>g.texture).filter(Boolean))) {
          const meshURL=new URL(this.el.dataset.mesh,location.href);
          const url=new URL(`${name}.png`,meshURL);url.search=meshURL.search;
          const image=new Image();image.src=url;await image.decode();
          const texture=gl.createTexture();this.textures[name]=texture;gl.bindTexture(gl.TEXTURE_2D,texture);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        }
        gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
        this.ready=true;this.el.dataset.state='ready';this.tools.hidden=false;
        this.status.textContent='Drag to rotate · scroll or pinch to zoom';
        this.queue();
      } catch(error) {
        this.el.dataset.state='fallback';this.status.textContent='3D unavailable — showing the still image.';
        this.tools.hidden=true;
      } finally {this.loading=false;}
    }
    draw() {
      const gl=this.gl,canvas=this.canvas,ratio=Math.min(devicePixelRatio||1,2);
      const w=Math.min(1600,Math.round(canvas.clientWidth*ratio)),h=Math.round(w*.75);
      if(!w) return;
      if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
      gl.viewport(0,0,w,h);gl.clearColor(11/255,14/255,16/255,1);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(this.program);gl.bindVertexArray(this.vao);
      const a=this.azimuth,p=this.elevation,e=[3*Math.cos(p)*Math.sin(a),3*Math.sin(p),3*Math.cos(p)*Math.cos(a)];
      const halfHeight=.82/this.zoom,halfWidth=halfHeight*w/h;
      const projection=new Float32Array([1/halfWidth,0,0,0,0,1/halfHeight,0,0,0,0,-2/8,0,0,0,-1.025,1]);
      gl.uniformMatrix4fv(this.uniforms.vp,false,mul(projection,look(e)));gl.uniform3fv(this.uniforms.eye,e);
      for(const g of this.groups) {
        gl.uniform3fv(this.uniforms.col,g.color);gl.uniform1f(this.uniforms.metal,g.metal);
        gl.uniform1i(this.uniforms.mode,g.texture?1:0);
        if(g.texture){gl.bindTexture(gl.TEXTURE_2D,this.textures[g.texture]);gl.uniform4fv(this.uniforms.rect,g.rect);}
        gl.drawElements(gl.TRIANGLES,g.count,gl.UNSIGNED_INT,g.start*4);
      }
      this.el.classList.add('viewer-ready');
    }
  }
  const viewers=[...document.querySelectorAll('.model-viewer')].map(el=>new Viewer(el));
  if('IntersectionObserver' in window) {
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){const v=viewers.find(v=>v.el===entry.target);v.visible=entry.isIntersecting;if(v.visible){v.start();v.queue();}}
    },{rootMargin:'150px'});
    viewers.forEach(v=>observer.observe(v.el));
  } else viewers.forEach(v=>{v.visible=true;v.start();});
  document.addEventListener('visibilitychange',()=>viewers.forEach(v=>v.queue()));
})();
