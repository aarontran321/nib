import * as T from '/three.js';
import {makeMachine} from './machine.js';
import {makeStudio} from './studio.js';

export function makeView(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.toneMapping=T.NeutralToneMapping;
  renderer.toneMappingExposure=1.04;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(35,1,.01,120);
  const block=makeStudio(scene,renderer), pose=makeMachine(scene);
  const towers=[block,block.clone()];
  scene.add(towers[1]);
  const plane=new T.Plane(new T.Vector3(0,0,1),0), ray=new T.Raycaster();
  const paper=document.createElement('canvas');
  paper.width=paper.height=2048;
  const ctx=paper.getContext('2d'), map=new T.CanvasTexture(paper);
  map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=false; map.minFilter=T.LinearFilter;
  const sheet=new T.Mesh(new T.PlaneGeometry(1.8,1.8),
    new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  sheet.position.z=.00035; scene.add(sheet);
  let bounds,az=null,tilt=1.07,zoom=1,overhead=false;
  // Until the user orbits, portrait screens look along the arm's reach so the
  // workspace's long axis runs up the screen.
  const autoAz=()=>innerWidth/innerHeight<.85?(overhead?-Math.PI/2:-.6):(overhead?0:.38);
  function resize(){
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(innerWidth,innerHeight,false);
  }
  function fit(request,frames){
    let l=-.11,r=.69,b=-.24,t=.27;
    function include(x,y,m){
      l=Math.min(l,x-m); r=Math.max(r,x+m); b=Math.min(b,y-m); t=Math.max(t,y+m);
    }
    for(const xy of request.blocks)include(...xy,.06);
    for(const p of request.points)include(...p,.012);
    for(const [,,,x,y] of frames){
      include(x,y,.03);
    }
    bounds={l,r,b,t};
  }
  function orient(shot){
    const aspect=innerWidth/innerHeight,{l,r,b,t}=bounds;
    const angle=shot?.az??az??autoAz(), pitch=shot?.tilt??tilt;
    const v=new T.Vector3(Math.sin(angle)*Math.sin(pitch),-Math.cos(angle)*Math.sin(pitch),Math.cos(pitch));
    const center=new T.Vector3((l+r)/2,(b+t)/2,.245*Math.sin(pitch));
    const w=(r-l)*Math.abs(Math.cos(angle))+(t-b)*Math.abs(Math.sin(angle));
    const h=((t-b)*Math.abs(Math.cos(angle))+(r-l)*Math.abs(Math.sin(angle)))*Math.cos(pitch)+.67*Math.sin(pitch);
    const pad=Math.min(.14,48/innerHeight);
    const span=shot ? shot.span*Math.max(1,16/9/aspect)
                    : Math.max(w/(aspect*.88),h/(1-pad))/zoom/(aspect<.85&&!overhead?1.15:1);
    if(shot)center.set(...shot.center);
    camera.up.set(-Math.sin(angle)*Math.cos(pitch),Math.cos(angle)*Math.cos(pitch),Math.sin(pitch));
    if(!shot)center.addScaledVector(camera.up,-span*.035*Math.sin(pitch));
    camera.aspect=aspect;camera.fov=shot?.fov??(6+26*Math.min(1,pitch/.4));
    camera.position.copy(center).addScaledVector(v,span/(2*Math.tan(camera.fov*Math.PI/360)));
    camera.lookAt(center);

    camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function point(e,height=0){
    plane.constant=-height;
    ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
    const p=ray.ray.intersectPlane(plane,new T.Vector3());
    return p?[p.x,p.y]:null;
  }
  function hit(e){
    point(e);
    const nearest=ray.intersectObjects(towers,true).find(i=>i.point.z>.001);
    if(!nearest)return null;
    let o=nearest.object;
    while(o&&!towers.includes(o))o=o.parent;
    return o?{tower:towers.indexOf(o),height:nearest.point.z}:null;
  }
  // Committed ink lives on its own layer so long drawings stay cheap to repaint.
  const layer=document.createElement('canvas');
  layer.width=layer.height=paper.width;
  const lctx=layer.getContext('2d');
  const k=paper.width/1.8;
  function line(c,points,color,width,dash=[]){
    if(points.length<2)return;
    c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.beginPath();
    for(const p of points)c.lineTo(...p);
    c.stroke();
  }
  function frameInk(c,frames,upto,color){
    let segment=[],down=false;
    const flush=()=>{if(down)line(c,segment,color,.0046)};
    for(let i=0;i<=upto&&i<frames.length;i++){
      const [,,,x,y,ink]=frames[i];
      if(ink!==down){flush();segment=[];down=ink}
      segment.push([x,y]);
    }
    flush();
  }
  function setSheet(strokes){
    lctx.setTransform(1,0,0,1,0,0);lctx.clearRect(0,0,layer.width,layer.height);
    lctx.setTransform(k,0,0,-k,layer.width/2,layer.height/2);
    lctx.lineCap=lctx.lineJoin='round';
    for(const s of strokes)frameInk(lctx,s.frames,Infinity,s.color);
  }
  // state: {towers, sample, gap, contact, request, pending, live, editing, shot}
  function draw(st){
    const sample=st.sample||[0,.087277713,1.461830386,0,0,false,-1.566542842];
    orient(st.shot);
    pose(sample[1],sample[2],sample[6],st.gap??.012,sample[5],sample[8]);
    towers.forEach((tower,i)=>tower.position.set(...st.towers[i],0));
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,paper.width,paper.height);
    if(!st.shot)ctx.drawImage(layer,0,0);
    ctx.setTransform(k,0,0,-k,paper.width/2,paper.height/2);
    ctx.lineCap=ctx.lineJoin='round';
    for(const p of st.pending||[])line(ctx,p.points,p.color+'aa',.0022,[.0001,.006]);
    if(st.request){
      const pts=st.shot?st.request.points.slice(0,Math.ceil(st.shot.reveal*st.request.points.length)):st.request.points;
      line(ctx,pts,'#53544f',.0024,[.0001,.006]);
    }
    if(st.editing){
      // The visible guide describes radial reach only. IK still checks joint limits.
      ctx.strokeStyle='#62615b66';ctx.lineWidth=.0014;ctx.setLineDash([.005,.006]);
      for(const radius of [.757,.18]){
        ctx.beginPath();ctx.arc(0,0,radius,0,2*Math.PI);ctx.stroke();
      }
    }
    const live=st.live;
    if(live&&(!st.shot||st.shot.reveal===1)){
      for(const p of live.skipped||[])line(ctx,p,'#d74d12',.0036,[.006,.006]);
      frameInk(ctx,live.frames,live.index,live.color);
    }
    map.needsUpdate=true;
    renderer.render(scene,camera);
  }
  resize();
  return {fit,point,hit,draw,setSheet,resize,
    orbit(dx,dy){az=(az??autoAz())-dx*.007;tilt=Math.min(1.31,Math.max(0,tilt+dy*.006))},
    zoomBy(factor){zoom=Math.max(.46,Math.min(3,zoom*factor))},
    reset(top=false){overhead=top;az=null;tilt=top?0:1.07;zoom=1},
    screen(x,y,z=0){
      const p=new T.Vector3(x,y,z).project(camera);
      return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2];
    }};
}
