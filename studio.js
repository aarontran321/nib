import * as T from '/three.js';
import { RoundedBoxGeometry } from '/RoundedBoxGeometry.js';

// Local linear-HDR light tent. Narrow softboxes give the bearings readable
// highlights even when the camera looks straight down the shaft.
function studioMap() {
  const w=256, h=128, rgb=new Uint16Array(w*h*4);
  for(let j=0; j<h; j++){
    const lat=Math.PI*((j+.5)/h-.5);
    for(let i=0; i<w; i++){
      const lon=2*Math.PI*((i+.5)/w-.5);
      const x=Math.cos(lon)*Math.cos(lat), y=Math.sin(lat), z=Math.sin(lon)*Math.cos(lat);
      let light=z<0 ? .22 : .08+.15*z;
      if(x<-.5 && Math.abs(y)<.45 && z>.08 && z<.73)light+=4.5;
      if(y>.68 && Math.abs(x)<.59 && z>.15 && z<.32)light+=3;
      if(x>.8 && Math.abs(y)<.1 && z>-.1 && z<.58)light+=2.5;
      if(z>.92)light+=1;
      const k=4*(j*w+i);
      rgb[k]=rgb[k+1]=rgb[k+2]=T.DataUtils.toHalfFloat(light);
      rgb[k+3]=T.DataUtils.toHalfFloat(1);
    }
  }
  const env=new T.DataTexture(rgb,w,h,T.RGBAFormat,T.HalfFloatType);
  env.mapping=T.EquirectangularReflectionMapping;
  env.magFilter=env.minFilter=T.LinearFilter;
  env.needsUpdate=true;
  return env;
}

function tile(size,draw){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  draw(canvas.getContext('2d'),size);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

function enamel(color,metalness=.05,roughness=.59){
  return new T.MeshStandardMaterial({color,metalness,roughness});
}

function part(parent,geometry,material,x,y,z){
  const obj=new T.Mesh(geometry,material);
  obj.position.set(x,y,z);
  obj.castShadow=obj.receiveShadow=true;
  parent.add(obj);
  return obj;
}

function casting(parent,w,d,h,corner,bevel,x,y,z,material){
  const path=new T.Shape();
  const a=w/2-corner,b=d/2-corner,r=corner-bevel;
  for(const [i,[u,v]] of [[a,b],[-a,b],[-a,-b],[a,-b]].entries()){
    path.absarc(u,v,r,i*Math.PI/2,(i+1)*Math.PI/2,false);
  }
  path.closePath();
  const geometry=new T.ExtrudeGeometry(path,{depth:h-2*bevel,bevelThickness:bevel,
    bevelSize:bevel,bevelSegments:4,curveSegments:6});
  return part(parent,geometry,material,x,y,z+bevel);
}

function draftingSurface(){
  // Top-face UVs from ExtrudeGeometry are XY in metres. The texture uses
  // machine coordinates in millimetres, with positive Y away from the operator.
  const map=tile(3072,(c,n)=>{
    c.setTransform(n/1800,0,0,n/1800,n/2,n/2);
    c.fillStyle='#e7e6e0';c.fillRect(-900,-900,1800,1800);
    c.fillStyle='#bdbcb4';
    for(let x=-750;x<=800;x+=50)for(let y=-700;y<=700;y+=50){
      c.beginPath();c.arc(x,y,1.1,0,2*Math.PI);c.fill();
    }
    c.strokeStyle='#bcbdb6';c.lineWidth=.75;
    c.beginPath();c.roundRect(-760,-715,1580,1430,19);c.stroke();
    function ruler(direction=1){
      c.fillStyle='#777971';c.font='500 11px monospace';c.textAlign='center';
      for(let mm=-700; mm<=700; mm+=5){
        const major=mm%100===0;
        const length=major?17:mm%50===0?12:mm%10===0?7:3;
        c.fillRect(mm-.46,0,.92,length);
        if(major)c.fillText(String(mm*direction),mm,31);
      }
      c.fillText('mm',746,13);
    }
    c.save();c.translate(0,723);ruler();c.restore();
    c.save();c.translate(-768,0);c.rotate(Math.PI/2);ruler(-1);c.restore();
    c.fillStyle='#858781';
    for(const x of [-720,720])for(const y of [-680,680]){
      c.fillRect(x-10,y-.65,20,1.3);c.fillRect(x-.65,y-10,1.3,20);
      c.beginPath();c.arc(x,y,6,0,Math.PI*2);c.stroke();
    }
  });
  map.repeat.set(1/1.8,1/1.8);
  map.offset.set(.5+.03/1.8,.5);
  map.anisotropy=4;
  return new T.MeshStandardMaterial({map,roughness:.9});
}

function shadow(parent,x,y,z,w,d,opacity,blur){
  const map=tile(128,(c,n)=>{
    c.fillStyle='#271e18';c.filter='blur('+blur+'px)';
    c.fillRect(22,22,n-44,n-44);
  });
  const shade=new T.Mesh(new T.PlaneGeometry(w,d),
    new T.MeshBasicMaterial({map,transparent:true,opacity,depthWrite:false}));
  shade.position.set(x,y,z);
  shade.raycast=()=>{};
  parent.add(shade);
}

function workbench(){
  const bench=new T.Group();
  const shell=enamel(0xd5d5cf), frame=enamel(0x3a3d40,.48,.48);
  const foot=enamel(0x232428), metal=enamel(0xb9bab8,.8,.32);
  const floor=part(bench,new T.PlaneGeometry(80,80),enamel(0xa8a7a2,0,.96),0,0,-.4);
  floor.castShadow=false;
  shadow(bench,.03,0,-.3988,2.5,2.24,.26,9);
  casting(bench,1.7,1.56,.056,.058,.006,.03,0,-.056,[draftingSurface(),shell]);
  casting(bench,1.682,1.542,.012,.053,.002,.03,0,-.068,frame);
  casting(bench,1.67,1.53,.062,.05,.006,.03,0,-.13,shell);
  casting(bench,1.60,1.46,.017,.042,.003,.03,0,-.147,frame);
  for(const x of [-.67,.73])for(const y of [-.63,.63]){
    part(bench,new RoundedBoxGeometry(.137,.137,.215,3,.022),shell,x,y,-.249);
    part(bench,new RoundedBoxGeometry(.14,.14,.015,3,.005),frame,x,y,-.359);
    const stem=part(bench,new T.CylinderGeometry(.044,.044,.023,32),metal,x,y,-.376);
    const pad=part(bench,new T.CylinderGeometry(.06,.063,.018,32),foot,x,y,-.391);
    stem.rotation.x=pad.rotation.x=Math.PI/2;
    shadow(bench,x,y,-.3985,.195,.195,.58,9);
  }
  return bench;
}

function obstacle(){
  const block=new T.Group();
  const orange=enamel(0xff5903,.03,.54), seal=enamel(0x742504,.1,.63);
  const alloy=enamel(0xa2a3a1,.82,.34), graphite=enamel(0x272828,.32,.5);
  shadow(block,0,0,.00021,.146,.146,.54,6);
  for(const [w,h,z,r,material] of [
    [.094,.01,0,.003,graphite],
    [.10,.232,.008,.008,orange],
    [.094,.005,.238,.002,seal],
    [.10,.025,.242,.007,orange],
  ]){
    part(block,new RoundedBoxGeometry(w,w,h,3,r),material,0,0,z+h/2);
  }
  // Four captive hex fasteners and a fluted central grip.
  for(const x of [-.032,.032])for(const y of [-.032,.032]){
    const head=part(block,new T.CylinderGeometry(.0046,.005,.0015,18),alloy,x,y,.26755);
    const socket=part(block,new T.CylinderGeometry(.0024,.0024,.0006,6),graphite,x,y,.2683);
    head.rotation.x=socket.rotation.x=Math.PI/2;
  }
  const ribs=new T.InstancedMesh(new RoundedBoxGeometry(.041,.0035,.004,2,.0016),orange,5);
  for(let i=0;i<5;i++)ribs.setMatrixAt(i,new T.Matrix4().makeTranslation(0,(i-2)*.007,.268));
  ribs.castShadow=ribs.receiveShadow=true;
  block.add(ribs);
  return block;
}

export function makeStudio(scene,renderer){
  scene.background=new T.Color(0xd8d6d0);
  scene.fog=new T.Fog(0xd8d6d0,4,11);
  scene.environment=studioMap();
  scene.environmentIntensity=.47;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const key=new T.DirectionalLight(0xfff7ef,1.6);
  key.position.set(-1.6,1.55,3.35);
  key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-1.45,right:1.45,top:1.45,bottom:-1.45,near:1,far:6});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias=-.0001;
  key.shadow.normalBias=.0007;
  key.shadow.radius=3.5;
  const fill=new T.HemisphereLight(0xf7faff,0xf0e6d8,.88);
  fill.position.set(0,0,1);
  const edge=new T.DirectionalLight(0xe1ecff,.63);
  edge.position.set(1.2,-.48,.83);
  const block=obstacle();
  scene.add(key,key.target,fill,edge,workbench(),block);
  return block;
}
