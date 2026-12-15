import * as T from '/three.js';
import {makeMachine} from './machine.js';
import {makeStudio} from './studio.js';

export function makeView(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,9);
  const block=makeStudio(scene,renderer), pose=makeMachine(scene);
  const plane=new T.Plane(new T.Vector3(0,0,1),0), ray=new T.Raycaster();
  const paper=document.createElement('canvas');
  paper.width=paper.height=2048;
  const ctx=paper.getContext('2d'), map=new T.CanvasTexture(paper);
  map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=false; map.minFilter=T.LinearFilter;
  const sheet=new T.Mesh(new T.PlaneGeometry(1.8,1.8),
    new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  sheet.position.z=.00035; scene.add(sheet);
  let bounds,az=-.16,tilt=.54,zoom=1;
  function resize(){
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(innerWidth,innerHeight,false);
  }
  function fit(request,frames){
    let l=-.075,r=.65,b=-.215,t=.32;
    function include(x,y,m){
      l=Math.min(l,x-m); r=Math.max(r,x+m); b=Math.min(b,y-m); t=Math.max(t,y+m);
    }
    include(...request.block,.06);
    for(const p of request.points)include(...p,.012);
    for(const [,a,,x,y] of frames){
      include(.4*Math.cos(a),.4*Math.sin(a),.05);include(x,y,.03);
    }
    bounds={l,r,b,t};
  }
  function orient(shot){
    const aspect=innerWidth/innerHeight,{l,r,b,t}=bounds;
    const angle=shot?.az??az, pitch=shot?.tilt??tilt;
    const v=new T.Vector3(Math.sin(angle)*Math.sin(pitch),-Math.cos(angle)*Math.sin(pitch),Math.cos(pitch));
    const center=new T.Vector3((l+r)/2,(b+t)/2,.045);
    const w=(r-l)*Math.abs(Math.cos(angle))+(t-b)*Math.abs(Math.sin(angle));
    const h=((t-b)*Math.abs(Math.cos(angle))+(r-l)*Math.abs(Math.sin(angle)))*Math.cos(pitch)+.15*Math.sin(pitch);
    const pad=Math.min(.36,160/innerHeight);
    const span=shot ? shot.span*Math.max(1,16/9/aspect)
                    : Math.max(w/(aspect*.93),h/(1-pad))/zoom;
    if(shot)center.set(...shot.center);
    camera.up.set(-Math.sin(angle)*Math.cos(pitch),Math.cos(angle)*Math.cos(pitch),Math.sin(pitch));
    if(!shot)center.addScaledVector(camera.up,-span*.035);
    camera.position.copy(center).addScaledVector(v,2);
    camera.lookAt(center);
    Object.assign(camera,{left:-span*aspect/2,right:span*aspect/2,top:span/2,bottom:-span/2});
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function point(e){
    ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
    const p=ray.ray.intersectPlane(plane,new T.Vector3());
    return [p.x,p.y];
  }
  function hit(e){
    point(e);
    return ray.intersectObjects(block.children,false).some(i=>i.point.z>.001);
  }
  function draw(request,data,index,editing,shot){
    const f=data?.frames||[], sample=f[index]||[0,.6,-1.2,0,0,false];
    orient(shot);
    pose(sample[1],sample[2],data?.physics?.[index]?.[0]??.012,sample[5]);
    block.position.set(...request.block,0);
    const k=paper.width/1.8;
    ctx.setTransform(k,0,0,-k,paper.width/2,paper.height/2);
    ctx.clearRect(-.9,-.9,1.8,1.8);
    ctx.lineCap=ctx.lineJoin='round';
    function line(points,color,width,dash=[]){
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();
      for(const p of points)ctx.lineTo(...p);
      ctx.stroke();
    }
    line(shot?request.points.slice(0,Math.ceil(shot.reveal*request.points.length)):request.points,'#53544f',.0024,[.0001,.006]);
    if(editing){
      // The visible guide describes radial reach only. IK still checks joint limits.
      ctx.strokeStyle='#62615b80';ctx.lineWidth=.0016;ctx.setLineDash([.005,.006]);
      for(const radius of [.72,Math.sqrt(.4**2+.32**2+2*.4*.32*Math.cos(2.8))]){
        ctx.beginPath();ctx.arc(0,0,radius,0,2*Math.PI);ctx.stroke();
      }
    }
    if(!editing&&(!shot||shot.reveal===1)){
      for(const p of data?.skipped||[])line(p,'#d74d12',.0036,[.006,.006]);
      let segment=[],down=false,touched=data?.routedApproach;
      function flush(){
        if(down)line(segment,'#1849bb',.0046);
        else if(touched)line(segment,'#6383aa',.002,[.004,.006]);
      }
      for(let i=0;i<=index&&i<f.length;i++){
        const [,,,x,y,ink]=f[i];
        if(ink!==down){flush();segment=[];down=ink;touched||=ink}
        segment.push([x,y]);
      }
      flush();
    }
    map.needsUpdate=true;
    renderer.render(scene,camera);
  }
  resize();
  return {fit,point,hit,draw,resize,
    orbit(dx,dy){az-=dx*.007;tilt=Math.min(1.31,Math.max(0,tilt+dy*.006))},
    zoomBy(factor){zoom=Math.max(.75,Math.min(3,zoom*factor))},
    reset(top=false){az=top?0:-.16;tilt=top?0:.54;zoom=1},
    screen(x,y,z=0){
      const p=new T.Vector3(x,y,z).project(camera);
      return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2];
    }};
}
