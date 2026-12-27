import { Html } from "./html.ts";

/** Mesma paleta escura do site da Aferi. */
export const ESTILO = new Html(`
:root{color-scheme:dark;--fundo:#08090b;--cartao:#111317;--linha:rgba(255,255,255,.12);--tinta:#f5f6f7;--media:#c3c8cf;--suave:#9198a2;--marca:#ff7a1a;--elo:#ffa35f;--bom:#3dd68c;--ruim:#f58b85;--aviso:#f5b84b}
*{box-sizing:border-box}
body{margin:0;background:var(--fundo);color:var(--tinta);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
a{color:var(--elo);text-underline-offset:.2em;text-decoration-thickness:1px}
a:hover{color:var(--tinta)}
:focus-visible{outline:2px solid var(--marca);outline-offset:3px;border-radius:2px}
.pular{position:absolute;left:-999px}
.pular:focus{left:1rem;top:.5rem;background:var(--fundo);padding:.5rem 1rem;z-index:1}
.faixa{margin:0;padding:.55rem 1rem;background:#2b1a06;color:var(--aviso);text-align:center;font-weight:600}
.topo,main,.rodape{max-width:66rem;margin:0 auto;padding:1rem}
.topo{display:flex;flex-wrap:wrap;gap:.75rem 1.5rem;align-items:center;border-bottom:1px solid var(--linha)}
.marca{font-weight:700;font-size:1.1rem;color:var(--tinta);text-decoration:none}
.topo nav{margin-left:auto}
form{display:flex;flex:1 1 20rem;gap:.5rem}
form label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
input{flex:1;min-width:0;padding:.6rem .8rem;font:inherit;color:var(--tinta);background:var(--cartao);border:1px solid var(--suave);border-radius:.5rem}
button{padding:.6rem 1rem;font:inherit;font-weight:600;color:#0b0b0c;background:var(--marca);border:0;border-radius:.5rem;cursor:pointer}
h1{font-size:clamp(1.4rem,4vw,2rem);line-height:1.25;margin:1.5rem 0 .5rem;text-wrap:balance}
h2{font-size:1.15rem;margin:2.25rem 0 .75rem}
.sub{color:var(--suave);margin:.25rem 0}
section>.cartao+.sub{margin-top:1.25rem}
.cartao{background:var(--cartao);border:1px solid var(--linha);border-radius:.75rem;padding:.25rem 1rem}
dl{margin:0}
dl>div{display:grid;grid-template-columns:12rem 1fr;gap:.25rem 1rem;padding:.65rem 0;border-top:1px solid var(--linha)}
dl>div:first-child{border-top:0}
dt{color:var(--suave)}
dd{margin:0}
code,.num{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em}
ul,ol{list-style:none;margin:0;padding:0}
.lista>li{padding:.75rem 0;border-top:1px solid var(--linha)}
.lista>li:first-child{border-top:0}
.lista p{margin:0;color:var(--suave);font-size:.92rem}
.lista a.frase{font-weight:600;color:var(--tinta)}
.selo{display:inline-block;padding:.05rem .55rem;border:1px solid currentColor;border-radius:1rem;font-size:.82rem;font-weight:600}
.bom{color:var(--bom)}.ruim{color:var(--ruim)}.aviso{color:var(--aviso)}
.passos{display:flex;flex-wrap:wrap;gap:1rem;margin:1rem 0}
details{margin-top:1.5rem}
summary{cursor:pointer;color:var(--media)}
pre{white-space:pre-wrap;max-height:20rem;overflow:auto;background:var(--cartao);border:1px solid var(--linha);border-radius:.75rem;padding:1rem;font-size:.85rem}
.rodape{margin-top:3rem;color:var(--suave);border-top:1px solid var(--linha);font-size:.92rem}
@media(max-width:40rem){dl>div{grid-template-columns:1fr}.topo nav{margin-left:0}form{order:3;flex-basis:100%}}
`);
