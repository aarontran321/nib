// Seconds on the edit timeline. The underlying run plays once at real speed.
export function film(t){
  const mix=(a,b,x)=>a+(b-a)*x;
  const ease=(a,b)=>{const x=Math.min(1,Math.max(0,(t-a)/(b-a)));return x*x*(3-2*x)};
  const motion=Math.max(0,t-1.25);
  let shot;
  if(t<2.52){
    const u=ease(0,2.52);
    shot={az:mix(-.76,-.32,u),tilt:mix(1.29,.99,u),span:mix(1.55,.96,u),center:[mix(.04,.21,u),.008,mix(.02,.235,u)]};
  }else if(t<3.26){
    shot={az:-1.14+.22*(t-2.5),tilt:1.32,span:.135,center:[.462,-.069,.043],fov:19};
  }else if(t<4.53){
    const u=ease(3.2,4.6);
    shot={az:mix(1.83,2.14,u),tilt:mix(.72,1.03,u),span:.38,center:[.531,-.035,.067]};
  }else if(t<7.19){
    const u=ease(4.45,7.3);
    shot={az:mix(.48,1.31,u),tilt:mix(1.25,.89,u),span:mix(.91,.94,u),center:[.295,.012,.24]};
  }else if(t<9.73){
    const u=ease(7.1,9.9);
    shot={az:mix(-.12,-.43,u),tilt:mix(.25,.69,u),span:mix(.53,.62,u),center:[.431,-.057,.053],fov:23};
  }else if(t<12.04){
    const u=ease(9.55,12.2);
    shot={az:mix(-.31,.09,u),tilt:mix(1.29,1.03,u),span:mix(.87,1.01,u),center:[.27,0,.245]};
  }else if(t<13.17){
    shot={az:-1.35+.32*(t-12),tilt:1.18,span:.23,center:[.452,-.092,.064],fov:21};
  }else{
    const u=ease(13,16);
    shot={az:mix(-.36,-.69,u),tilt:mix(.89,1.16,u),span:mix(.97,1.32,u),center:[.20,.03,.21]};
  }
  return {motion,shot,reveal:ease(0,1.17)};
}
