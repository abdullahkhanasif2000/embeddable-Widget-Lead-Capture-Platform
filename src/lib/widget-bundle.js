export const WIDGET_FILE = "v1.js";

export const WIDGET_JS = String.raw`(function(){
var s=document.currentScript||document.querySelector('script[src*="widget/v1.js"]');
if(!s||!s.src)return;
var u=new URL(s.src),id=u.searchParams.get("id");
if(!id)return;
var api=u.origin+"/api/public-routes";
function h(t,p,k){var e=document.createElement(t);for(var a in p||{})e.setAttribute(a,p[a]);(k||[]).forEach(function(c){e.appendChild(typeof c==="string"?document.createTextNode(c):c)});return e}
function uid(){return(window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2)}
fetch(api+"/config/"+encodeURIComponent(id)).then(function(r){if(!r.ok)throw new Error("config");return r.json()}).then(render).catch(function(){});
function render(cfg){
var host=h("div",{"data-lead-widget":id}),root=host.attachShadow({mode:"open"}),c=cfg.theme_color||"#10b981",pop=cfg.type==="cta_popover",key=uid();
var css=":host{all:initial;font-family:system-ui,sans-serif}"+
".card{box-sizing:border-box;background:#fff;color:#111;border:1px solid #e5e7eb;border-radius:14px;padding:20px;width:100%;max-width:380px;box-shadow:0 8px 30px rgba(0,0,0,.1)}"+
"h3{margin:0 0 6px;font-size:18px}p{margin:0 0 14px;color:#555;font-size:14px}"+
"label{display:block;font-size:13px;margin-bottom:10px;color:#333}"+
"input,textarea{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:9px 10px;border:1px solid #d1d5db;border-radius:8px;font:inherit}"+
"button{cursor:pointer;border:0;border-radius:8px;padding:10px 16px;font:inherit;font-weight:600;color:#fff;background:"+c+"}"+
"button[type=submit]{width:100%}button:disabled{opacity:.6}.msg{margin-top:10px;font-size:13px;min-height:16px}"+
".pop{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:10px}";
var st=h("style");st.textContent=css;root.appendChild(st);
var form=h("form",{novalidate:""}),inputs={},msg=h("div",{"class":"msg"});
(cfg.fields||[]).forEach(function(f){var i=h(f.type==="textarea"?"textarea":"input",{name:f.name,type:f.type==="email"?"email":"text"});if(f.required)i.required=true;inputs[f.name]=i;form.appendChild(h("label",{},[f.label+(f.required?" *":""),i]))});
var trap=h("input",{name:"website",tabindex:"-1",autocomplete:"off","aria-hidden":"true",style:"position:absolute;left:-9999px;opacity:0;height:0"});
var btn=h("button",{type:"submit"},[cfg.button_text]);
form.appendChild(trap);form.appendChild(btn);form.appendChild(msg);
form.addEventListener("submit",function(e){e.preventDefault();if(!form.reportValidity())return;
var data={};Object.keys(inputs).forEach(function(k){data[k]=inputs[k].value});btn.disabled=true;msg.textContent="";
fetch(api+"/submissions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({widget_id:id,data:data,website:trap.value,idempotency_key:key,page_url:location.href.slice(0,500)})})
.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
.then(function(x){if(x.ok){form.reset();key=uid();msg.style.color="#047857";msg.textContent="Thanks! We will be in touch."}else{msg.style.color="#b91c1c";msg.textContent=(x.j&&x.j.message)||"Something went wrong."}})
.catch(function(){msg.style.color="#b91c1c";msg.textContent="Network error, please retry."})
.then(function(){btn.disabled=false})});
var card=h("div",{"class":"card"},[h("h3",{},[cfg.title])]);
if(cfg.description)card.appendChild(h("p",{},[cfg.description]));
card.appendChild(form);
if(!pop){s.parentNode.insertBefore(host,s);root.appendChild(card);return}
var wrap=h("div",{"class":"pop"}),open=h("button",{type:"button"},[cfg.title]);
card.style.display="none";open.addEventListener("click",function(){card.style.display=card.style.display==="none"?"block":"none"});
wrap.appendChild(card);wrap.appendChild(open);root.appendChild(wrap);
setTimeout(function(){document.body.appendChild(host)},(cfg.delay_seconds||0)*1000);
}
})();`;