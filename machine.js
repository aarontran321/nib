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
  const upper = pivot(base, 'Shoulder');
  const fore = pivot(upper, 'Elbow', 400);
  const holder = pivot(fore, 'Chuck', 320);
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
  function arm(p,length,root,tip,z) {
    shell(p,length,root,tip,[[7,z],[3,z+1],[1.4,z+3],[1,z+6],[1,z+8]],ceramicEdge);
    shell(p,length,root,tip,[[1.8,z+7.9],[1.8,z+9.5]],graphite);
    shell(p,length,root,tip,[[2,z+9.4],[.6,z+10],[0,z+11.5],[0,z+20],
      [.5,z+24],[2,z+27],[5,z+29.5],[9,z+30.8],[14,z+31]],porcelain);
    for(const [x,r] of [[root*1.45,root],[length-tip*1.58,tip]]) {
      for(const sign of [-1,1])screw(p,x,sign*r*.36,z+31,1.55);
    }
  }

  // Stationary foot, isolation pad, machined shoulder race.
  drum(base,0,0,68,0,5,rubber,1.6);
  drum(base,0,0,70,4,12,graphite,2);
  ring(base,0,61.5,12,6,3,Math.PI/6);
  turned(base,0,0,[[0,11],[54,11],[54,14],[53,16],[49,20],[48,24],[0,24]],porcelain);
  drum(base,0,0,47,23,27,steel,.7);
  drum(base,0,0,46,27,33,rubber,.7);
  drum(base,0,0,46.4,29,30.6,ember,.4);
  arm(upper,400,47,34,32);
  arm(fore,320,36,21,71);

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
  drive(upper,0,63,42);
  drum(upper,400,0,32,62,66,graphite,1);
  drum(upper,400,0,31,66,68,bright,.7);
  drum(upper,400,0,29,68,72,rubber,.8);
  drive(fore,0,102,31.5);

  // Small asymmetric maker's mark and recessed cooling slots.
  for(let i=0;i<3;i++)bar(upper,91+i*6,0,63.15,3,14, .42,ember,-.42);
  for(let i=0;i<6;i++) {
    const x=304+i*5;
    bar(upper,x,0,63.06,1.6,18-i*1.7,.2,gunmetal,-.18);
  }

  // Fixed linear guide and moving cartridge share the exact same tip axis.
  drum(holder,0,0,17,50,74,graphite,2);
  drum(holder,0,0,15,48,52,steel,.7);
  drum(holder,0,0,18,101,106,graphite,1);
  drum(holder,0,0,15.5,106,109,steel,.7);
  drum(holder,0,0,13,109,113,rubber,1);
  ring(holder,0,16,106,3,1.1);
  drum(pen,0,0,2.1,0,4,reservoir,.7,24);
  turned(pen,0,0,[[2,3],[3,4],[6.4,15],[6.4,21],[0,21]],bright,32);
  drum(pen,0,0,7,18,34,graphite,.9,32);
  drum(pen,0,0,7.8,32,118,steel,.7,32);
  drum(pen,0,0,8.2,115,122,ember,.5,40);
  drum(pen,0,0,10,121,136,graphite,1.5,48);
  drum(pen,0,0,8,135.9,137,steel,.45,40);
  drum(pen,0,0,6.3,137,138.5,signal,.65,40);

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
  return function pose(a,b,gap=.012,contact=false) {
    upper.rotation.z=a;
    fore.rotation.z=b;
    pen.position.z=Math.max(0,gap)*1000;
    signal.color.setHex(contact ? 0x2049cf : 0x202327);
    signal.emissive.setHex(contact ? 0x092778 : 0x000000);
  };
}
