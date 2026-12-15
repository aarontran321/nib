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

function table(){
  const map=tile(512,(c,n)=>{
    c.fillStyle='#e6e5e1';c.fillRect(0,0,n,n);
    c.fillStyle='#aba99f';
    for(let x=64;x<n;x+=128)for(let y=64;y<n;y+=128){
      c.beginPath();c.arc(x,y,1.8,0,2*Math.PI);c.fill();
    }
  });
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(100,100);
  map.offset.set(.125,.125);
  map.anisotropy=4;
  const floor=new T.Mesh(new T.PlaneGeometry(20,20),
    new T.MeshStandardMaterial({map,roughness:.96}));
  floor.receiveShadow=true;
  return floor;
}

// Soft occlusion at the narrow foot is independent of the key light's shadow.
function footprint(){
  const map=tile(128,(c,n)=>{
    c.fillStyle='#26170d';
    c.filter='blur(6px)';
    c.fillRect(21,21,n-42,n-42);
  });
  const shade=new T.Mesh(new T.PlaneGeometry(.146,.146),
    new T.MeshBasicMaterial({map,transparent:true,opacity:.55,depthWrite:false}));
  shade.position.z=.00004;
  shade.raycast=()=>{};
  return shade;
}

function obstacle(){
  const block=new T.Group();
  block.add(footprint());
  function housing(width,height,base,radius,color){
    const mesh=new T.Mesh(new RoundedBoxGeometry(width,width,height,3,radius),
      new T.MeshStandardMaterial({color,roughness:.62}));
    mesh.position.z=base+height/2;
    mesh.castShadow=mesh.receiveShadow=true;
    block.add(mesh);
  }
  housing(.094,.007,0,.002,0x8e2f0b);
  housing(.1,.094,.006,.007,0xff5003);

  // Recessed grip pattern, with the lower lip facing the key light.
  const grip=tile(256,(c,n)=>{
    for(let x=48;x<n;x+=80)for(let y=48;y<n;y+=80){
      const g=c.createLinearGradient(x-8,y-14,x+8,y+14);
      g.addColorStop(0,'#902201');g.addColorStop(.74,'#da4204');g.addColorStop(1,'#ffb16a');
      c.fillStyle=g;c.beginPath();c.arc(x,y,17,0,Math.PI*2);c.fill();
    }
  });
  const detail=new T.Mesh(new T.PlaneGeometry(.033,.033),
    new T.MeshStandardMaterial({map:grip,transparent:true,depthWrite:false,roughness:.56}));
  detail.position.z=.10005;
  block.add(detail);
  return block;
}

export function makeStudio(scene,renderer){
  scene.background=new T.Color(0xf1efe9);
  scene.environment=studioMap();
  scene.environmentIntensity=.47;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const key=new T.DirectionalLight(0xfff7ef,1.6);
  key.position.set(-.72,.93,1.7);
  key.target.position.set(.23,0,0);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-1.08,right:1.08,top:1.08,bottom:-1.08,near:.4,far:4});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias=-.0001;
  key.shadow.normalBias=.0007;
  key.shadow.radius=4;
  const fill=new T.HemisphereLight(0xf7faff,0xf0e6d8,.88);
  fill.position.set(0,0,1);
  const edge=new T.DirectionalLight(0xe1ecff,.63);
  edge.position.set(1.2,-.48,.83);
  const block=obstacle();
  scene.add(key,key.target,fill,edge,table(),block);
  return block;
}
