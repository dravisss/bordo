// Acabamento da cena: sombra de contato e cor final. Feito à mão porque o three 0.188 não traz passe de oclusão.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const PROF = `uniform sampler2D tDepth;uniform mat4 uInv;
vec3 lugar(vec2 q){vec4 p=uInv*vec4(vec3(q,texture2D(tDepth,q).x)*2.-1.,1.);return p.xyz/p.w;}`;

/** Desenha a cena com bordas suaves num alvo próprio: a suavização é paga uma vez, não a cada passe. */
export class Cena extends Pass {
  constructor(scene, camera, amostras = 4) {
    super();
    this.needsSwap = false;
    Object.assign(this, { scene, camera });
    this.alvo = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: amostras,
      depthTexture: new THREE.DepthTexture(4, 4),
    });
  }
  setSize(w, h) {
    this.alvo.setSize(w, h);
  }
  render(renderer) {
    renderer.setRenderTarget(this.alvo);
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.alvo.depthTexture.dispose();
    this.alvo.dispose();
  }
}

/** Escurece encontros: porta na parede, pedra no chão, copa sobre copa. Calcula em meia resolução. */
export class Oclusao extends Pass {
  /** Lê direto da `Cena`: é o passe que vem logo depois dela. */
  constructor(cena, { raio = 0.6, forca = 1 } = {}) {
    super();
    this.cena = cena;
    this.camera = cena.camera;
    this.meia = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType });
    this.calc = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uInv: { value: new THREE.Matrix4() },
        uProj: { value: new THREE.Matrix4() },
        uPx: { value: new THREE.Vector2() },
        uRaio: { value: raio },
      },
      vertexShader: VERT,
      fragmentShader: `varying vec2 v;uniform mat4 uProj;uniform vec2 uPx;uniform float uRaio;${PROF}
void main(){
  float z=texture2D(tDepth,v).x;
  if(z>.9999){gl_FragColor=vec4(1.,1e4,0.,1.);return;}
  vec3 p=lugar(v);
  vec3 a=lugar(v+vec2(uPx.x,0.))-p,b=p-lugar(v-vec2(uPx.x,0.)),c=lugar(v+vec2(0.,uPx.y))-p,d=p-lugar(v-vec2(0.,uPx.y));
  vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
  // raio em tela, com teto: de muito perto não vira mancha
  float rt=min(uRaio*uProj[1][1]*.5/-p.z,.11),asp=uPx.x/uPx.y;
  float giro=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832,s=0.;
  for(int i=0;i<12;i++){
    float f=(float(i)+.5)/12.,g=giro+float(i)*2.39996;
    vec3 q=lugar(v+vec2(cos(g)*asp,sin(g))*f*f*rt+vec2(cos(g),sin(g))*uPx*1.5)-p;
    float l=dot(q,q),perto=max(0.,1.-l/(uRaio*uRaio));
    s+=max(0.,dot(q,n)/sqrt(l+1e-5)-.12)*perto;
  }
  gl_FragColor=vec4(clamp(1.-s/12.*2.1,0.,1.),-p.z,0.,1.);
}`,
    });
    this.junta = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.meia.texture },
        uPx: { value: new THREE.Vector2() },
        uForca: { value: forca },
      },
      vertexShader: VERT,
      // o alfa zero marca o papel dos quadros: ele não recebe sombra nem ajuste de cor
      fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse,tAo;uniform vec2 uPx;uniform float uForca;
void main(){vec4 c=texture2D(tDiffuse,v);float z=texture2D(tAo,v).y,s=0.,w=0.;
  for(int x=-1;x<=2;x++)for(int y=-1;y<=2;y++){vec2 o=texture2D(tAo,v+(vec2(x,y)-.5)*uPx).xy;float g=exp(-abs(o.y-z)*9.)+1e-3;s+=o.x*g;w+=g;}
  float ao=mix(1.,s/w,uForca*c.a);
  gl_FragColor=vec4(c.rgb*mix(vec3(.30,.20,.22),vec3(1.),ao),c.a);}`,
    });
    this.quad = new FullScreenQuad();
  }
  setSize(w, h) {
    const L = Math.max(1, Math.round(w / 2)),
      A = Math.max(1, Math.round(h / 2));
    this.meia.setSize(L, A);
    this.calc.uniforms.uPx.value.set(1 / L, 1 / A);
    this.junta.uniforms.uPx.value.set(1 / L, 1 / A);
  }
  render(renderer, escrita) {
    const u = this.calc.uniforms;
    u.tDepth.value = this.cena.alvo.depthTexture;
    u.uInv.value.copy(this.camera.projectionMatrixInverse);
    u.uProj.value.copy(this.camera.projectionMatrix);
    this.quad.material = this.calc;
    renderer.setRenderTarget(this.meia);
    this.quad.render(renderer);
    this.junta.uniforms.tDiffuse.value = this.cena.alvo.texture;
    this.quad.material = this.junta;
    renderer.setRenderTarget(this.renderToScreen ? null : escrita);
    this.quad.render(renderer);
  }
  dispose() {
    this.meia.dispose();
    this.calc.dispose();
    this.junta.dispose();
    this.quad.dispose();
  }
}

/** Cor final: preserva o matiz do pigmento, esfria as sombras e aquece as luzes. */
export class CorFinal extends Pass {
  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uExp: { value: 1 }, uNoite: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse;uniform float uExp,uNoite;
vec3 neutro(vec3 c){float x=min(c.r,min(c.g,c.b)),o=x<.08?x-6.25*x*x:.04;c-=o;float p=max(c.r,max(c.g,c.b));
  if(p<.76)return c;float d=.24,n=1.-d*d/(p+d-.76);c*=n/p;float g=1.-1./(.15*(p-n)+1.);return mix(c,vec3(n),g);}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(.41666))-.055,step(.0031308,c));}
void main(){vec4 t=texture2D(tDiffuse,v);vec3 c=neutro(max(t.rgb,0.)*uExp);
  float l=dot(c,vec3(.2126,.7152,.0722));
  // verdes puxam para oliva; o resto perde um pouco de grito
  float vd=max(0.,c.g-max(c.r,c.b));c.g-=vd*.34;c.r+=vd*.1;
  c=mix(vec3(l),c,.84);
  c*=mix(mix(vec3(.93,.97,1.09),vec3(1.035,1.005,.95),smoothstep(.03,.55,l)),vec3(1.),uNoite*.7);
  c=srgb(clamp(c,0.,1.));
  // curva suave: firma as sombras sem estourar o claro
  c=mix(c,c*c*(3.-2.*c),.18);
  gl_FragColor=vec4(mix(srgb(clamp(t.rgb,0.,1.)),c,clamp(t.a,0.,1.)),1.);}`,
    });
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer, escrita, leitura) {
    this.material.uniforms.tDiffuse.value = leitura.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : escrita);
    this.quad.render(renderer);
  }
  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}
/** Papel de quadro: sai na tela com a cor exata com que foi pintado. */
export function corExata(material) {
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\ngl_FragColor.a=0.;',
    );
  };
  material.customProgramCacheKey = () => 'cor-exata';
  return material;
}
