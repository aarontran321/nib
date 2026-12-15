import * as T from '/three.js';

// All shop dimensions below are in mm. The assembled rig exposes SI coordinates.
export function makeMachine(scene) {
  const tau = 2 * Math.PI;
  const finish = (color, roughness, metalness = 0) =>
    new T.MeshStandardMaterial({color, roughness, metalness});
  const porcelain = finish(0xf4efe3, .32, .06);
  const ceramicEdge = finish(0xd0cbbf, .44, .09);
  const graphite = finish(0x282a2b, .37, .31);
  const rubber = finish(0x121518, .66);
  const steel = finish(0xa5a69e, .3, .64);
  const bright = finish(0xd9d9d3, .22, .64);
  const gunmetal = finish(0x54585a, .28, .48);
  const ember = finish(0xff540e, .34, .08);
  const reservoir = finish(0x1940b1, .32);
  const signal = finish(0x222629, .28);
  const parts = [];
  function pivot(parent, name, x = 0) {
    const p = new T.Group();
    p.name = name;
    p.position.x = x;
    parent.add(p);
    parts.push(p);
    return p;
  }
  const base = pivot(scene, 'Mount');
  base.scale.setScalar(.001);
  const turret = pivot(base, 'Yaw');
  const upper = pivot(turret, 'Shoulder');
  upper.position.z = 190;
  const fore = pivot(upper, 'Elbow', 400);
  const holder = pivot(fore, 'Chuck', 360);
  const pen = pivot(holder, 'Stylus');

  function add(p, geometry, material, x = 0, y = 0, z = 0, angle = 0) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = angle;
    p.add(mesh);
    return mesh;
  }

  // Radius/height profiles give the turned edges real highlights at grazing angles.
  function turned(p, x, y, profile, mat, sides = 64) {
    const path = profile.map(([r,z]) => new T.Vector2(r,z));
    const geometry = new T.LatheGeometry(path, sides);
    geometry.rotateX(Math.PI/2);
    add(p, geometry, mat, x, y);
  }
  function drum(p,x,y,r,lo,hi,mat,b = .5,n = 64) {
    const d = Math.min(b, (hi-lo)*.46, r*.48);
    turned(p,x,y,[[0,lo],[r-d,lo],[r-.29*d,lo+.29*d],[r,lo+d],
      [r,hi-d],[r-.29*d,hi-.29*d],[r-d,hi],[0,hi]],mat,n);
  }
  function screw(p,x,y,z,r) {
    drum(p,x,y,r*1.23,z-.35,z+.1,rubber,.08,16);
    drum(p,x,y,r,z+.04,z+.47,steel,.18,16);
    drum(p,x,y,r*.51,z+.46,z+.51,rubber,0,6);
  }
  function ring(p,x,r,z,count,size,offset=0) {
    for(let i=0;i<count;i++){
      const a=tau*i/count+offset;
      screw(p,x+r*Math.cos(a),r*Math.sin(a),z,size);
    }
  }
  function bar(p,x,y,z,w,d,h,mat,a=0) {
    add(p,new T.BoxGeometry(w,d,h),mat,x,y,z,a);
  }

  // One continuous rounded casting. Each loop is an offset of two tangent
  // semicircles, so the sidewall narrows smoothly towards the next bearing.
  function shell(p,length,root,tip,loops,mat) {
    const vertices=[], faces=[], segments=24, stride=2*(segments+1);
    for(const [inset,z] of loops) {
      for(let side=0;side<2;side++) {
        const radius=(side?root:tip)-inset;
        for(let i=0;i<=segments;i++) {
          const a=Math.PI*(i/segments-.5+side);
          vertices.push((side?0:length)+radius*Math.cos(a),radius*Math.sin(a),z);
        }
      }
    }
    for(let k=1;k<loops.length;k++) {
      for(let i=0;i<stride;i++) {
        const a=(k-1)*stride+i, b=(k-1)*stride+(i+1)%stride;
        faces.push(a,b,b+stride,a,b+stride,a+stride);
      }
    }
    const end=(loops.length-1)*stride;
    for(let i=1;i<stride-1;i++)faces.push(0,i+1,i,end,end+i,end+i+1);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    add(p,geometry,mat);
  }
  // Machine both faces from the same side profile. Its local +Z points out
  // along the axle, +X along the link. Bake each piece into its rigid parent.
  function cheek(part, side, x, z, build, angle = 0) {
    const face=new T.Group();
    build(face);
    face.rotation.x=-side*Math.PI/2;
    face.rotateZ(-side*angle);
    face.position.set(x,0,z);
    face.updateMatrix();
    for(const mesh of [...face.children]) {
      mesh.applyMatrix4(face.matrix);
      part.add(mesh);
    }
  }
  function casting(p,length,root,tip,lo,hi,mat) {
    const d=Math.min(6, (hi-lo)*.42);
    shell(p,length,root,tip,[[d,lo],[d*.3,lo+d*.3],[0,lo+d],[0,hi-d],
      [d*.12,hi-d*.5],[d*.4,hi-d*.16],[d,hi],[d+2,hi]],mat);
  }

  // The yaw turntable sits on a weighted flange, isolated from the worktop.
  drum(base,0,0,87,0,5,rubber,2);
  drum(base,0,0,90,4,16,graphite,3);
  ring(base,0,80,16,8,3.2,Math.PI/8);
  turned(base,0,0,[[0,15],[71,15],[71,20],[69,23],[67,27],[67,31],[0,31]],ceramicEdge);
  drum(base,0,0,66,30,34,steel,1);
  drum(base,0,0,64,34,40,rubber,.8);
  drum(turret,0,0,64.5,36.2,38.5,ember,.5);
  drum(turret,0,0,69,40,63,porcelain,5);
  drum(turret,0,0,61,62,66,graphite,2);
  bar(turret,0,-69,50,3,1,9,graphite);

  function drive(p,x,z,r) {
    drum(p,x,0,r,z-.6,z+2.2,rubber,.8);
    drum(p,x,0,r*.95,z+2,z+4,bright,.9);
    drum(p,x,0,r*.88,z+3,z+9,graphite,2);
    ring(p,x,r*.70,z+9,6,r*.045,Math.PI/6);
    drum(p,x,0,r*.57,z+8.9,z+9.8,gunmetal,.4);
    drum(p,x,0,r*.52,z+9.7,z+10.5,rubber,.4);
    drum(p,x,0,r*.455,z+10.4,z+12.5,graphite,1);
    bar(p,x+r*.30,0,z+12.55,r*.19,1.8,.25,porcelain);
    // The index on the moving cap is keyed to the shaft, not the light.
    bar(p,x+r*.765,0,z+9.05,r*.115,2.5,.3,ember);
  }
  // A split yoke supports each pitch axis. The next arm occupies the
  // open space between its cheeks, including at folded elbow angles.
  for(const side of [-1,1]) {
    cheek(turret,side,0,84,p=>{
      casting(p,106,39,53,40,62,porcelain);
      for(let i=0;i<5;i++)
        bar(p,12+i*6,0,62.1,2.3,31-i*2,.35,graphite);
      drum(p,106,0,39,35,41,gunmetal,1);
      drum(p,106,0,43,62,65,rubber,1);
    },Math.PI/2);
    cheek(upper,side,0,0,p=>{
      drive(p,0,65,41);
      casting(p,400,44,37,24,37,porcelain);
      drum(p,400,0,31,20,25,steel,1);
      // Counterweight is behind the shoulder axle and moves with the link.
      bar(p,-50,0,13,74,30,26,gunmetal);
      drum(p,-84,0,30,0,31,graphite,3);
      drum(p,-84,0,24,30,33,gunmetal,1);
      drum(p,-84,0,20,33,34,rubber,.4);
      screw(p,-84,0,34,4);
      for(let i=0;i<3;i++)bar(p,67+i*7,0,37.12,3,17,.45,ember,-.42);
      for(let i=0;i<7;i++)bar(p,300+i*6,0,37.1,2,23-i*1.5,.34,graphite,-.18);
      for(const x of [111,273])for(const y of [-19,19])screw(p,x,y,37,1.9);
    });
    cheek(fore,side,0,0,p=>{
      drive(p,0,37,32.5);
      casting(p,360,32,20,13,22,porcelain);
      drum(p,360,0,17,11.5,14,steel,.5);
      for(const x of [56,276])for(const y of [-12,12])screw(p,x,y,22,1.45);
      for(let i=0;i<4;i++)bar(p,89+i*5,0,22.1,1.8,16,.34,gunmetal,-.23);
    });
    cheek(holder,side,0,0,p=>{
      drum(p,0,0,17,22,24,rubber,.6);
      drum(p,0,0,15.5,24,27,steel,.8);
      drum(p,0,0,12.5,27,29,graphite,1);
      bar(p,0,6,29.1,1.6,6,.3,ember);
      for(const x of [-7,7])screw(p,x,0,29,1.6);
    });
  }
  cheek(upper,-1,0,0,p=>{
    casting(p,314,42,31,-24.5,24.5,ceramicEdge);
    drum(p,0,0,36,-39,39,graphite,1);
  });
  cheek(fore,-1,0,0,p=>{
    casting(p,282,30,19,-13.5,13.5,ceramicEdge);
    drum(p,0,0,27,-22,22,graphite,1);
  });

  // The tool plate counter-rotates at the wrist. The orange sleeve is
  // fixed, and the nib, reservoir and top plunger move as one cartridge.
  drum(holder,0,0,12.5,-62,17,graphite,2);
  drum(holder,0,0,14,-54,-29,ember,1.6);
  drum(holder,0,0,14.5,-32,-27,gunmetal,.5);
  drum(holder,0,0,14,-61,-55,steel,.7);
  drum(holder,0,0,11.5,-69,-62,rubber,.7);
  drum(holder,0,0,10,16,20,steel,.6);
  drum(pen,0,0,1.8,0,4,reservoir,.7,24);
  turned(pen,0,0,[[1.8,3],[3,4],[6.4,15],[6.4,21],[0,21]],bright,32);
  drum(pen,0,0,7,18,34,graphite,.9,32);
  for(let z=21;z<32;z+=3)drum(pen,0,0,7.4,z,z+1.2,gunmetal,.3,32);
  drum(pen,0,0,7.8,32,159,steel,.7,32);
  drum(pen,0,0,8.2,151,158,ember,.5,40);
  drum(pen,0,0,10,158,167,graphite,1.5,48);
  drum(pen,0,0,8,166.9,168,steel,.45,40);
  drum(pen,0,0,6.3,168,169.5,signal,.65,40);

  // Batch rigid details by finish. Bolts, rims and slots never animate
  // independently, so they should not each cost a shadow pass draw call.
  for(const part of parts) {
    const batches=new Map();
    for(const m of [...part.children]) {
      if(!m.isMesh)continue;
      m.updateMatrix();
      const geo=m.geometry.applyMatrix4(m.matrix);
      const batch=batches.get(m.material) || {positions:[],normals:[],indices:[]};
      const offset=batch.positions.length/3;
      batch.positions.push(...geo.attributes.position.array);
      batch.normals.push(...geo.attributes.normal.array);
      for(const i of geo.index.array)batch.indices.push(i+offset);
      batches.set(m.material,batch);
      part.remove(m);
      geo.dispose();
    }
    for(const [mat,batch] of batches) {
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(batch.positions,3));
      g.setAttribute('normal',new T.Float32BufferAttribute(batch.normals,3));
      g.setIndex(batch.indices);
      const mesh=add(part,g,mat);
      mesh.castShadow=mesh.receiveShadow=true;
    }
  }
  return function pose(yaw,shoulder,elbow,gap=.012,contact=false,level=-shoulder-elbow) {
    turret.rotation.z=yaw;
    upper.rotation.y=-shoulder;
    fore.rotation.y=-elbow;
    holder.rotation.y=-level;
    pen.position.z=gap*1000-130;
    signal.color.setHex(contact ? 0x2049cf : 0x202327);
    signal.emissive.setHex(contact ? 0x092778 : 0x000000);
  };
}
