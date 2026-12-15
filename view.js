import * as T from '/three.js';
import {makeMachine, makeGhost} from './machine.js';
import {makeStudio} from './studio.js';

export function makeView(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.toneMapping=T.NeutralToneMapping;
  renderer.toneMappingExposure=1.04;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(35,1,.01,120);
  const block=makeStudio(scene,renderer), pose=makeMachine(scene), ghost=makeGhost(scene);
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
  // Anything grabbable under the cursor: a tower, or a rigid part of the arm.
  function pick(e){
    point(e);
    const parts=Object.values(pose.parts||{});
    const hits=ray.intersectObjects([...towers,...parts],true).filter(i=>i.point.z>.001);
    for(const h of hits){
      let o=h.object;
      while(o&&!towers.includes(o))o=o.parent;
      if(o)return {kind:'tower',tower:towers.indexOf(o),height:h.point.z,point:h.point.toArray()};
      const part=pose.partOf?.(h.object);
      if(part)return {kind:'arm',part,point:h.point.toArray()};
    }
    return null;
  }
  // Ray hit with the plane through `anchor` facing the camera: where a grabbed point should go.
  function drag(e,anchor){
    ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
    const n=camera.getWorldDirection(new T.Vector3());
    const pl=new T.Plane().setFromNormalAndCoplanarPoint(n,new T.Vector3(...anchor));
    const p=ray.ray.intersectPlane(pl,new T.Vector3());
    return p?p.toArray():null;
  }
  // Ink lives on its own canvas layer: live segments are painted once, as MuJoCo
  // reports contact, and the whole layer is repainted only for undo/clear.
  const layer=document.createElement('canvas');
  layer.width=layer.height=paper.width;
  const lctx=layer.getContext('2d');
  const k=paper.width/1.8;
  lctx.setTransform(k,0,0,-k,layer.width/2,layer.height/2);
  lctx.lineCap=lctx.lineJoin='round';
  function line(c,points,color,width,dash=[]){
    if(points.length<2)return;
    c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.beginPath();
    for(const p of points)c.lineTo(p[0],p[1]);
    c.stroke();
  }
  const INK=.0046;
  function ink(a,b,color){line(lctx,[a,b],color,INK);inkVersion++}
  function setSheet(strokes){
    inkVersion++;
    lctx.save();lctx.setTransform(1,0,0,1,0,0);lctx.clearRect(0,0,layer.width,layer.height);lctx.restore();
    for(const s of strokes)for(const seg of s.segments)line(lctx,seg,s.color,INK);
  }
  const quat=new T.Quaternion();
  // The hand: a soft dot on the grabbed point and a thin tether to where it is being pulled.
  const tether=new T.Line(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(new Float32Array(6),3)),
    new T.LineBasicMaterial({color:0x2a5bd7,transparent:true,opacity:.7,depthTest:false}));
  const knob=new T.Mesh(new T.SphereGeometry(.007,20,12),new T.MeshBasicMaterial({color:0x2a5bd7,depthTest:false}));
  const hand=new T.Mesh(new T.RingGeometry(.011,.014,32),new T.MeshBasicMaterial({color:0x2a5bd7,transparent:true,opacity:.8,depthTest:false,side:T.DoubleSide}));
  for(const o of [tether,knob,hand]){o.renderOrder=10;o.raycast=()=>{};o.visible=false;scene.add(o)}
  // state: {pose, towers:[{pos,quat}], request, pending, skipped, guides, fx, shot}
  let inkVersion=0;
  function paint(st){
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,paper.width,paper.height);
    ctx.drawImage(layer,0,0);
    ctx.setTransform(k,0,0,-k,paper.width/2,paper.height/2);
    ctx.lineCap=ctx.lineJoin='round';
    for(const q of st.pending||[])line(ctx,q.points,q.color+'99',.0022,[.0001,.006]);
    if(st.request)line(ctx,st.request,'#53544f',.0024,[.0001,.006]);
    for(const q of st.skipped||[])line(ctx,q,'#d74d12',.0036,[.006,.006]);
    if(st.guides){
      // The visible guide describes radial reach only. IK still checks joint limits.
      ctx.strokeStyle='#62615b66';ctx.lineWidth=.0014;ctx.setLineDash([.005,.006]);
      for(const radius of [.757,.18]){ctx.beginPath();ctx.arc(0,0,radius,0,2*Math.PI);ctx.stroke()}
    }
    map.needsUpdate=true;
  }
  // Repaint and re-upload the 2048² paper texture only when what is on it changes.
  let painted='';
  function draw(st){
    orient(st.shot);
    const p=st.pose;
    if(p)pose(p.q[0],p.q[1],p.q[2],p.gap,p.load>.01,p.level,st.fx||{});
    // The controller's target, shown only when the real arm is pulled away from it.
    const g=st.ghost;ghost(g?.q[0]??0,g?.q[1]??0,g?.q[2]??0,p?.gap??.012,g?.opacity??0);
    st.towers.forEach((t,i)=>{
      towers[i].position.set(t.pos[0],t.pos[1],t.pos[2]-.135);
      // The mesh origin is the tower's base centre; MuJoCo's body origin is its centre.
      quat.set(t.quat[1],t.quat[2],t.quat[3],t.quat[0]);
      towers[i].quaternion.copy(quat);
      towers[i].position.set(t.pos[0],t.pos[1],t.pos[2]).add(new T.Vector3(0,0,-.135).applyQuaternion(quat));
    });
    const key=inkVersion+'|'+(st.pending||[]).map(q=>q.points.length+':'+q.points[0][0]).join(',')+'|'+(st.request?.length??-1)+'|'+
      (st.skipped||[]).map(q=>q.length).join(',')+'|'+!!st.guides;
    if(key!==painted){painted=key;paint(st)}
    const pull=st.pull;
    for(const o of [tether,knob,hand])o.visible=!!pull;
    if(pull){
      tether.geometry.attributes.position.array.set([...pull.from,...pull.to]);
      tether.geometry.attributes.position.needsUpdate=true;
      knob.position.set(...pull.from);hand.position.set(...pull.to);hand.lookAt(camera.position);
    }
    renderer.render(scene,camera);
  }
  resize();
  return {fit,point,pick,drag,draw,ink,setSheet,resize,
    orbit(dx,dy){az=(az??autoAz())-dx*.007;tilt=Math.min(1.31,Math.max(0,tilt+dy*.006))},
    zoomBy(factor){zoom=Math.max(.46,Math.min(3,zoom*factor))},
    reset(top=false){overhead=top;az=null;tilt=top?0:1.07;zoom=1},
    screen(x,y,z=0){
      const p=new T.Vector3(x,y,z).project(camera);
      return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2];
    }};
}
