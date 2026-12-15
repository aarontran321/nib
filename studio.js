import * as T from '/three.js';

// A seamless studio cyclorama: a warm paper-white ground lit by one large soft
// key, fading radially into a gradient void with no horizon, edge or seam.

// Linear-light palette, chosen so the faded ground and the void meet exactly.
const PAPER=new T.Color().setRGB(.62,.608,.586);
const HORIZON=new T.Color(), ZENITH=new T.Color();
const FOCUS=new T.Vector2(.24,0);

// Local linear-HDR light tent. Wide softboxes give lacquered parts long,
// gentle highlights even when the camera looks straight down the shaft.
function studioMap(){
  const w=256,h=128,rgb=new Uint16Array(w*h*4);
  const soft=(d,r)=>Math.exp(-(d*d)/(r*r));
  for(let j=0;j<h;j++){
    const lat=Math.PI*((j+.5)/h-.5);
    for(let i=0;i<w;i++){
      const lon=2*Math.PI*((i+.5)/w-.5);
      const x=Math.cos(lon)*Math.cos(lat),y=Math.sin(lat),z=Math.sin(lon)*Math.cos(lat);
      let light=z<0?.3+.05*z:.3+.22*z;
      light+=3.2*soft(Math.hypot(x+.62,y,z-.48),.42);
      light+=2.2*soft(Math.hypot(x,y-.86,z-.22),.36);
      light+=1.4*soft(Math.hypot(x-.82,y,z-.3),.3);
      light+=.9*soft(Math.hypot(x,y,z-1),.5);
      const k=4*(j*w+i);
      rgb[k]=T.DataUtils.toHalfFloat(light*1.02);
      rgb[k+1]=T.DataUtils.toHalfFloat(light);
      rgb[k+2]=T.DataUtils.toHalfFloat(light*.95);
      rgb[k+3]=T.DataUtils.toHalfFloat(1);
    }
  }
  const env=new T.DataTexture(rgb,w,h,T.RGBAFormat,T.HalfFloatType);
  env.mapping=T.EquirectangularReflectionMapping;
  env.magFilter=env.minFilter=T.LinearFilter;
  env.needsUpdate=true;
  return env;
}

const NOISE=`
float studioHash(vec2 p){
  p=fract(p*vec2(123.34,456.21));
  p+=dot(p,p+45.32);
  return fract(p.x*p.y);
}
float studioNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(studioHash(i),studioHash(i+vec2(1,0)),f.x),
             mix(studioHash(i+vec2(0,1)),studioHash(i+vec2(1,1)),f.x),f.y);
}`;

// The void: a camera-centred sphere drawn first. It goes through the same tone
// mapping as the lit ground so the two meet without a visible line.
function backdrop(){
  const material=new T.ShaderMaterial({
    uniforms:{horizon:{value:HORIZON},zenith:{value:ZENITH}},
    vertexShader:`
      varying vec3 vDir;
      void main(){
        vDir=normalize((modelMatrix*vec4(position,0.)).xyz);
        gl_Position=projectionMatrix*viewMatrix*vec4((modelMatrix*vec4(position,1.)).xyz,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader:`
      uniform vec3 horizon,zenith;
      varying vec3 vDir;
      ${NOISE}
      void main(){
        float e=clamp(normalize(vDir).z,0.,1.);
        vec3 c=mix(horizon,zenith,smoothstep(.0,.8,e));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(studioHash(gl_FragCoord.xy)-.5)/255.;
      }`,
    side:T.BackSide,depthWrite:false,depthTest:false,fog:false,
  });
  const sky=new T.Mesh(new T.SphereGeometry(40,48,24),material);
  sky.renderOrder=-1e6;
  sky.frustumCulled=false;
  sky.raycast=()=>{};
  sky.onBeforeRender=(renderer,scene,camera)=>{
    sky.position.copy(camera.position);
    sky.updateMatrixWorld();
  };
  return sky;
}

// The ground: paper-white near the arm, dissolving into the horizon tone with
// distance. Towers and the robot mount darken it with analytic contact
// occlusion, so nothing transparent has to sit between the ground and the ink.
function ground(scene){
  const towers=[],slots=4;
  const uniforms={
    studioHorizon:{value:HORIZON},
    studioFocus:{value:FOCUS},
    studioTowers:{value:Array.from({length:slots},()=>new T.Vector3(0,0,-1))},
  };
  const material=new T.MeshStandardMaterial({
    color:PAPER,roughness:.94,metalness:0,
    envMapIntensity:.45,dithering:true,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:4,
  });
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vStudioXY;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvStudioXY=(modelMatrix*vec4(transformed,1.)).xy;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec2 vStudioXY;
        uniform vec3 studioHorizon;
        uniform vec2 studioFocus;
        uniform vec3 studioTowers[${slots}];
        ${NOISE}
        float studioBox(vec2 p,float s,float r){
          vec2 q=abs(p)-vec2(s-r);
          return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
        }
        float studioContact(vec2 p){
          float ao=1.;
          for(int i=0;i<${slots};i++){
            vec3 t=studioTowers[i];
            if(t.z<0.)continue;
            float d=max(studioBox(p-t.xy,.05,.012),0.);
            ao*=1.-.34*exp(-d/.006)-.2*exp(-d/.045);
          }
          float m=max(length(p)-.088,0.);
          ao*=1.-.26*exp(-m/.007)-.14*exp(-m/.05);
          return ao;
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        {
          // Fine tooth, like heavy drawing paper. Fades before it can alias.
          float px=length(fwidth(vStudioXY));
          float tooth=studioNoise(vStudioXY*2600.)*.45+studioNoise(vStudioXY*900.)*.35+studioNoise(vStudioXY*260.)*.2;
          diffuseColor.rgb*=1.+.11*(tooth-.5)*(1.-smoothstep(.00012,.0005,px));
        }`)
      .replace('#include <tonemapping_fragment>',`
        gl_FragColor.rgb*=studioContact(vStudioXY);
        {
          vec2 q=(vStudioXY-studioFocus)*vec2(1.,1.12);
          float fade=smoothstep(.85,4.5,length(q));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,studioHorizon,fade);
        }
        #include <tonemapping_fragment>`);
  };
  material.customProgramCacheKey=()=>'studio-ground';
  const floor=new T.Mesh(new T.PlaneGeometry(80,80),material);
  floor.receiveShadow=true;
  floor.raycast=()=>{};
  floor.onBeforeRender=()=>{
    towers.length=0;
    scene.traverseVisible(o=>{if(o.userData.studioTower)towers.push(o)});
    uniforms.studioTowers.value.forEach((v,i)=>{
      const t=towers[i];
      if(t)v.set(t.matrixWorld.elements[12],t.matrixWorld.elements[13],1);
      else v.set(0,0,-1);
    });
  };
  return floor;
}

// A rounded-square prism with a soft top radius and a crisp base that meets
// the floor cleanly. Built as one swept surface with analytic normals.
function monolith(size=.1,height=.27,corner=.014,bevel=.007){
  const half=size/2,arc=10,cap=8;
  const outline=[];
  for(let q=0;q<4;q++){
    const cx=(q===0||q===3?1:-1)*(half-corner),cy=(q<2?1:-1)*(half-corner);
    for(let i=0;i<=arc;i++){
      const a=(q+i/arc)*Math.PI/2;
      outline.push([cx,cy,Math.cos(a),Math.sin(a)]);
    }
  }
  outline.push(outline[0]);
  const profile=[[0,0,0],[height-bevel,0,0]];
  for(let i=1;i<=cap;i++){
    const a=i/cap*Math.PI/2;
    profile.push([height-bevel+bevel*Math.sin(a),bevel*(1-Math.cos(a)),a]);
  }
  const position=[],normal=[],index=[];
  const n=outline.length;
  for(const [z,inset,a] of profile){
    for(const [cx,cy,nx,ny] of outline){
      const r=corner-inset;
      position.push(cx+nx*r,cy+ny*r,z);
      normal.push(nx*Math.cos(a),ny*Math.cos(a),Math.sin(a));
    }
  }
  for(let p=0;p<profile.length-1;p++){
    for(let i=0;i<n-1;i++){
      const a=p*n+i,b=a+1,c=a+n,d=c+1;
      index.push(a,b,d,a,d,c);
    }
  }
  const ring=(z,inset,nz)=>{
    const centre=position.length/3;
    position.push(0,0,z);normal.push(0,0,nz);
    for(const [cx,cy,nx,ny] of outline){
      const r=corner-inset;
      position.push(cx+nx*r,cy+ny*r,z);normal.push(0,0,nz);
    }
    for(let i=0;i<n-1;i++){
      if(nz>0)index.push(centre,centre+1+i,centre+2+i);
      else index.push(centre,centre+2+i,centre+1+i);
    }
  };
  ring(height,bevel,1);
  ring(0,0,-1);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

function obstacle(){
  const block=new T.Group();
  block.userData.studioTower=true;
  const body=new T.Mesh(monolith(),new T.MeshPhysicalMaterial({
    color:0xe24c0c,roughness:.5,metalness:0,
    clearcoat:.25,clearcoatRoughness:.3,envMapIntensity:.75,
  }));
  body.castShadow=body.receiveShadow=true;
  block.add(body);
  return block;
}

export function makeStudio(scene,renderer){
  scene.background=null;
  scene.fog=null;
  scene.environment=studioMap();
  scene.environmentIntensity=.5;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.VSMShadowMap;

  // One big overhead softbox does the shaping; a sky dome, a cool rim and a
  // low warm front card keep the shadow sides open and airy.
  const key=new T.DirectionalLight(0xfff6ec,1.55);
  key.position.set(-1.05,1.25,3.6);
  key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-1.3,right:1.3,top:1.3,bottom:-1.3,near:1.5,far:6.5});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.radius=4.5;
  key.shadow.blurSamples=12;
  key.shadow.bias=-.0004;
  key.shadow.normalBias=.002;
  const fill=new T.HemisphereLight(0xfbf8f3,0xe9dfd2,1.05);
  fill.position.set(0,0,1);
  const rim=new T.DirectionalLight(0xe6eeff,.4);
  rim.position.set(1.3,-.7,1.1);
  const front=new T.DirectionalLight(0xfff1e4,.38);
  front.position.set(.35,-1.7,.9);

  // The far ground and the void share one tone: the paper under the
  // unshadowed light, slightly dimmed so the work area reads as a lit pool.
  // Tuned by sampling renders: under this rig an up-facing Lambert surface
  // returns about 1.45x its albedo in linear light. Retune if lights change.
  const lit=1.45;
  HORIZON.copy(PAPER).multiplyScalar(lit*.95);
  ZENITH.copy(HORIZON).multiply(new T.Color().setRGB(.985,.995,1.02));
  const block=obstacle();
  scene.add(backdrop(),key,key.target,fill,rim,front,ground(scene),block);
  return block;
}
