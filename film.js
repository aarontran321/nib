// All times are seconds. The camera moves independently of the measured arm.
export function film(t){
  const mix=(a,b,x)=>a+(b-a)*x;
  const ease=(a,b)=>{const x=Math.min(1,Math.max(0,(t-a)/(b-a)));return x*x*(3-2*x)};
  const motion=Math.min(8.94,Math.max(0,t-1.5));
  let shot;
  if(t<2.12){
    const u=ease(0,2.6);
    shot={az:mix(-.46,-.12,u),tilt:mix(.85,.54,u),span:mix(.61,.53,u),center:[.306,.052,.05]};
  }else if(t<3.04){
    shot={az:1.36+.2*(t-2.1),tilt:1.31,span:.119,center:[.468,-.063,.039]};
  }else if(t<5.87){
    const u=ease(3,6);
    shot={az:mix(.56,.04,u),tilt:mix(.88,.23,u),span:mix(.35,.41,u),center:[.498,-.073,.038]};
  }else if(t<8.35){
    const u=ease(5.7,8.65);
    shot={az:mix(.06,-.17,u),tilt:mix(.15,.68,u),span:mix(.73,.67,u),center:[.309,.083,.04]};
  }else if(t<9.9){
    shot={az:-1.49+.18*(t-8.35),tilt:1.12,span:.21,center:[.424,-.117,.05]};
  }else{
    const u=ease(9.9,13);
    shot={az:mix(-.24,-.06,u),tilt:mix(.64,.43,u),span:mix(.53,.71,u),center:[.305,.018,.035]};
  }
  return {motion,shot,reveal:ease(0,1.32),title:ease(10.7,11.65)};
}
