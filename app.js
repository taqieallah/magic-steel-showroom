const api = "https://ooxtutjkvtyqexhtlyxq.supabase.co/rest/v1/";
const publishableKey = "sb_publishable_FsqhTwD6rmyBzfjFtEND0w_UrNZQaNl";
const $ = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const storage = 'magic-steel.showroom.cart.v1';
let cart, entries = [], selected, sending = false;
try { cart = JSON.parse(localStorage.getItem(storage)); } catch {}
if (!Array.isArray(cart?.lines)) cart = {lines:[], id:crypto.randomUUID()};
function persist(){ localStorage.setItem(storage,JSON.stringify(cart)); }
function changed(){ cart.id=crypto.randomUUID(); persist(); drawCart(); }
function element(tag,text){ const el=document.createElement(tag); el.textContent=text; return el; }
async function request(path,body){
  const response=await fetch(api+path,{method:body?'POST':'GET',headers:{apikey:publishableKey,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.code==='P0001'?error.message:'تعذر الاتصال بالمعرض. حاول مرة أخرى.');}
  return response.json();
}
function gallery(target,items,products){
  target.replaceChildren();
  for(const item of items){
    const card=element('article',''),img=new Image();img.src=item.image_url;img.alt=item.title;img.loading='lazy';
    card.append(img,element('small',item.category),element('h3',item.title),element('p',item.description));
    if(products){const button=element('button','اختيار المقاس والكمية');button.onclick=()=>{selected=item;$('configure').reset();$('itemTitle').textContent=item.title;dialog.showModal();};card.append(button);}
    target.append(card);
  }
  if(!items.length)target.append(element('p','لا توجد عناصر للعرض حاليًا.'));
}
function drawCatalog(){
  const q=$('search').value.trim();
  gallery($('catalog'),entries.filter(x=>x.kind==='product'&&(x.title+' '+x.category).includes(q)),true);
  gallery($('portfolio'),entries.filter(x=>x.kind==='project'),false);
}
function drawCart(){
  $('count').textContent=cart.lines.length;$('lines').replaceChildren();
  cart.lines.forEach((line,i)=>{
    const row=element('article',''), remove=element('button','حذف');remove.className='secondary';remove.onclick=()=>{if(sending)return;cart.lines.splice(i,1);changed();};
    row.append(element('strong',line.title+' × '+line.qty),element('p',[line.size,line.specs].filter(Boolean).join('\n')),remove);$('lines').append(row);
  });
  if(!cart.lines.length)$('lines').append(element('p','السلة فارغة.'));
  $('checkout').hidden=!cart.lines.length;
}
$('cancel').onclick=()=>dialog.close();
$('configure').onsubmit=e=>{
  e.preventDefault();if(sending)return;
  if(cart.lines.length>=50){alert('الحد الأقصى ٥٠ بندًا للطلب.');return;}
  const data=new FormData(e.target);
  cart.lines.push({product:selected.id,title:selected.title,qty:Number(data.get('qty')),size:data.get('size').trim(),specs:data.get('specs').trim()});
  changed();dialog.close();$('receipt').textContent='';
};
$('checkout').onsubmit=async e=>{
  e.preventDefault();if(sending||!cart.lines.length)return;
  const data=new FormData(e.target);sending=true;const button=e.target.querySelector('button');button.disabled=true;
  try{
    const id=await request('rpc/submit_showroom_request',{p_id:cart.id,p_name:data.get('name'),p_phone:data.get('phone'),p_lines:cart.lines});
    cart.lines=[];changed();$('checkout').reset();$('receipt').textContent='تم استلام طلبك. رقم المرجع '+id;
  }catch(err){$('receipt').textContent=err.message;}finally{sending=false;button.disabled=false;}
};
$('search').oninput=drawCatalog;drawCart();
request('showroom_entries?select=id,kind,title,description,image_url,category&published=eq.true&order=title').then(rows=>{entries=rows;drawCatalog();}).catch(err=>{$('loadStatus').textContent=err.message;});
