'use strict';
const $=id=>document.getElementById(id);
const api=window.catalog;
const providers=window.PrimeProviders;
const state={view:'home',ready:false,request:0,detail:0,selected:null,episode:'',sourceKey:'',objectUrl:null,subtitleUrl:null,lastSave:0};
function load(key,fallback){try{return JSON.parse(localStorage.getItem('prime.catalog.'+key))??fallback;}catch{return fallback;}}
function save(key,value){try{localStorage.setItem('prime.catalog.'+key,JSON.stringify(value));}catch{}}
let favorites=load('favorites',{}),history=load('history',{}),progress=load('progress',{});
const demo={id:0,type:'demo',title:'Big Buck Bunny',overview:'Court-métrage libre de la Blender Foundation (2008).',year:'2008'};
const demoUrl='https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
const key=item=>item.type+':'+item.id;
const errorText=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': Error: /,'');
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,fn){const n=node('button',text);n.type='button';n.onclick=fn;return n;}
function status(text){$('status').textContent=text;}
function normalize(item,type){return {id:item.id,type,title:item.title||item.name||'Sans titre',overview:item.overview||'',poster:item.poster_path||null,year:(item.release_date||item.first_air_date||'').slice(0,4),rating:Number(item.vote_average)||0};}
function poster(item){if(!item.poster||!/^\/[a-zA-Z0-9_.-]+$/.test(item.poster))return node('div','▶','placeholder');const img=node('img',null,'poster');img.alt='';img.loading='lazy';img.src='https://image.tmdb.org/t/p/w342'+item.poster;img.onerror=()=>img.replaceWith(node('div','▶','placeholder'));return img;}
function shelf(title,items){const s=node('section',null,'shelf');s.append(node('h2',title));if(!items.length){s.append(node('p','Aucun résultat.','muted'));return s;}const cards=node('div',null,'cards');for(const item of items){const card=button('',()=>details(item));card.className='card';card.append(poster(item),node('strong',item.title),node('small',[item.year,item.type==='tv'?'Série':item.type==='demo'?'Film libre':'Film',item.rating?'★ '+item.rating.toFixed(1):''].filter(Boolean).join(' · ')));cards.append(card);}s.append(cards);return s;}
function show(id){const d=$(id);if(!d.open)d.showModal();}
function close(id){if($(id).open)$(id).close();}
async function render(view,query=''){
  const req=++state.request;state.view=view;
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  $('hero').hidden=view!=='home';$('rows').replaceChildren();status('');
  if(view==='favorites'||view==='history'){
    const items=Object.values(view==='favorites'?favorites:history).reverse();
    $('rows').append(shelf(view==='favorites'?'Ma liste':'Récemment consultés',items));return;
  }
  if(view==='home')$('rows').append(shelf('Cinéma libre',[demo]));
  if(!state.ready){status('Configurez votre jeton TMDB pour accéder au catalogue. Le lecteur local reste disponible.');return;}
  status('Chargement du catalogue…');
  try{
    let requests;
    if(view==='home')requests=[['Tendances cinéma','trending/movie/week','movie',{}],['Séries populaires','trending/tv/week','tv',{}],['Prime Video en France','discover/movie','movie',{watch_region:'FR',with_watch_providers:'119',with_watch_monetization_types:'flatrate',sort_by:'popularity.desc'}]];
    else if(view==='search')requests=[['Films','search/movie','movie',{query}],['Séries','search/tv','tv',{query}]];
    else requests=[[view==='movie'?'Films':'Séries','discover/'+view,view,{sort_by:'popularity.desc'}]];
    const results=await Promise.allSettled(requests.map(r=>api.tmdb(r[1],r[3])));
    if(req!==state.request)return;
    for(let i=0;i<results.length;i++){const r=results[i];if(r.status==='fulfilled')$('rows').append(shelf(requests[i][0],(r.value.results||[]).map(x=>normalize(x,requests[i][2]))));else $('rows').append(node('p',requests[i][0]+' : '+errorText(r.reason),'muted'));}
    status(results.every(r=>r.status==='rejected')?'Impossible de charger le catalogue. Vérifiez le jeton et la connexion.':'');
  }catch(e){if(req===state.request)status(errorText(e));}
}
async function details(item){
  const request=++state.detail;state.selected=item;state.episode='';
  const body=$('detail-body');body.replaceChildren();
  history[key(item)]=item;save('history',history);
  const top=node('div',null,'detail-top'),text=node('div');
  if(item.poster)top.append(poster(item));
  text.append(node('h2',item.title),node('p',item.year||'','muted'),node('p',item.overview||'Aucune description disponible.'));top.append(text);body.append(top);
  const actions=node('div',null,'actions');
  const fav=button(favorites[key(item)]?'✓ Dans ma liste':'+ Ma liste',()=>{if(favorites[key(item)])delete favorites[key(item)];else favorites[key(item)]=item;save('favorites',favorites);fav.textContent=favorites[key(item)]?'✓ Dans ma liste':'+ Ma liste';});
  actions.append(fav,button(item.type==='demo'?'Lire le film libre':'Ouvrir mon lecteur',()=>openPlayer(item,state.episode,item.type==='demo'?'demo':item.type==='movie'?'provider':'local')));
  if(item.type!=='demo')actions.append(button('Prime Video officiel ↗',()=>api.openPrime().catch(e=>status(errorText(e)))));
  body.append(actions);show('details');
  if(item.type==='demo')return;
  const availability=node('section');availability.append(node('h3','Disponibilité en France'),node('p','Recherche…','muted'));body.append(availability);
  const route=item.type+'/'+item.id;
  api.tmdb(route+'/watch/providers').then(data=>{
    if(request!==state.detail)return;
    availability.replaceChildren(node('h3','Disponibilité en France'));
    const fr=data.results?.FR;
    if(!fr){availability.append(node('p','Aucune disponibilité indiquée.','muted'));return;}
    for(const [kind,label] of [['flatrate','Abonnement'],['free','Gratuit'],['ads','Avec publicité'],['rent','Location'],['buy','Achat']]){
      if(fr[kind]?.length)availability.append(node('p',label+' : '+fr[kind].map(p=>p.provider_name).join(', ')));
    }
    if(fr.link)availability.append(button('Voir les offres JustWatch / TMDB ↗',()=>api.external(fr.link).catch(e=>status(errorText(e)))));
  }).catch(e=>{if(request===state.detail)availability.replaceChildren(node('p',errorText(e),'muted'));});
  if(item.type==='tv'){
    const section=node('section');section.append(node('h3','Saisons et épisodes'));body.append(section);
    try{
      const data=await api.tmdb(route);if(request!==state.detail)return;
      const seasons=(data.seasons||[]).filter(s=>s.season_number>=0);
      if(!seasons.length){section.append(node('p','Aucune saison disponible.'));return;}
      const select=node('select'),episodes=node('div',null,'episodes');
      for(const s of seasons){const opt=node('option',s.name);opt.value=s.season_number;select.append(opt);}
      let seasonRequest=0;
      const loadSeason=async()=>{
        const seq=++seasonRequest;state.episode='';episodes.replaceChildren(node('p','Chargement…'));
        try{
          const result=await api.tmdb(route+'/season/'+select.value);
          if(request!==state.detail||seq!==seasonRequest)return;
          episodes.replaceChildren();
          for(const ep of result.episodes||[]){const label='S'+select.value+' E'+ep.episode_number+' — '+ep.name;episodes.append(button(label,()=>{state.episode='S'+select.value+'E'+ep.episode_number;openPlayer(item,state.episode,'provider');}));}
          if(!episodes.children.length)episodes.append(node('p','Aucun épisode.'));
        }catch(e){if(request===state.detail&&seq===seasonRequest)episodes.replaceChildren(node('p',errorText(e)));}
      };
      select.onchange=loadSeason;section.append(select,episodes);await loadSeason();
    }catch(e){if(request===state.detail)section.append(node('p',errorText(e)));}
  }
}
function persistPosition(){const v=$('video');if(state.sourceKey&&Number.isFinite(v.duration)&&v.duration>0){progress[state.sourceKey]=v.ended?0:v.currentTime;save('progress',progress);}}
function clearMedia(){persistPosition();const v=$('video');v.pause();v.removeAttribute('src');v.querySelectorAll('track').forEach(t=>t.remove());v.load();if(state.objectUrl)URL.revokeObjectURL(state.objectUrl);if(state.subtitleUrl)URL.revokeObjectURL(state.subtitleUrl);state.objectUrl=null;state.subtitleUrl=null;state.sourceKey='';$('subtitle').value='';}
let playerItem=null,playerEpisode='';
let embedTimer;
function clearEmbed(){clearTimeout(embedTimer);$('embed-frame').replaceChildren();$('reload-provider').hidden=true;$('provider-fullscreen').hidden=true;}
function providerSource(){return providers.list.some(p=>p.id===$('source').value);}
function configureProviders(){const select=$('source');for(const opt of Array.from(select.options)){if(providers.list.some(p=>p.id===opt.value))opt.remove();}for(const p of providers.list){if(providers.build(p.id,playerItem,playerEpisode)){const opt=node('option',p.name);opt.value=p.id;select.append(opt);}}}
function loadProvider(){const url=providers.build($('source').value,playerItem,playerEpisode);if(!url){$('player-status').textContent='Sélectionnez un film ou un épisode.';return;}clearEmbed();const frame=node('iframe');frame.title='Lecteur externe';frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-presentation');frame.setAttribute('allow','autoplay; fullscreen; encrypted-media; picture-in-picture');frame.allowFullscreen=true;frame.referrerPolicy='no-referrer';$('player-status').textContent='Chargement du fournisseur…';frame.onload=()=>{clearTimeout(embedTimer);$('player-status').textContent='Lecteur externe chargé. Si la vidéo ne démarre pas, choisissez une autre source.';};frame.onerror=()=>{$('player-status').textContent='Échec du lecteur externe. Essayez un autre fournisseur.';};frame.src=url;$('embed-frame').append(frame);$('reload-provider').hidden=false;$('provider-fullscreen').hidden=false;embedTimer=setTimeout(()=>{$('player-status').textContent='Le fournisseur ne répond pas encore. Vous pouvez recharger ou changer de source.';},12000);}
$('load-provider').onclick=loadProvider;$('reload-provider').onclick=loadProvider;$('provider-fullscreen').onclick=()=>{$('embed-frame').requestFullscreen().catch(e=>{$('player-status').textContent=errorText(e);});};
function play(url,identity){clearMedia();if(url.startsWith('blob:'))state.objectUrl=url;state.sourceKey=(playerItem?key(playerItem):'standalone')+':'+playerEpisode+':'+identity;$('video').src=url;$('player-status').textContent='Chargement…';$('video').play().catch(()=>{});}
function sourceChanged(){
  clearEmbed();clearMedia();$('player-status').textContent='';$('credit').textContent='';$('file').value='';
  const value=$('source').value;const remote=providerSource();$('video').hidden=remote;$('embed-container').hidden=!remote;$('subtitle-controls').hidden=remote;$('local-source').hidden=value!=='local';$('url-source').hidden=value!=='url';if(remote){save('provider',value);$('player-status').textContent='Sélectionnez Charger le fournisseur pour ouvrir le lecteur externe.';}
  if(value==='demo'){$('credit').textContent='© 2008 Blender Foundation / www.bigbuckbunny.org — CC BY 3.0';play(demoUrl,'demo');}
}
function openPlayer(item=null,episode='',source='local'){clearMedia();playerItem=item;playerEpisode=episode;configureProviders();if(source==='provider'){const preferred=load('provider','vidsrc');source=providers.build(preferred,item,episode)?preferred:providers.build('vidsrc',item,episode)?'vidsrc':'local';}$('player-title').textContent=item?item.title+(episode?' — '+episode:''):'Lecteur vidéo';$('source').value=source;close('details');show('player');sourceChanged();}
$('source').onchange=sourceChanged;
$('file').onchange=()=>{const f=$('file').files[0];if(f)play(URL.createObjectURL(f),'file:'+f.name+':'+f.size+':'+f.lastModified);};
$('url-source').onsubmit=e=>{e.preventDefault();try{const u=new URL($('url').value);if(u.protocol!=='https:'||u.username||u.password)throw Error('Une URL HTTPS directe est requise.');play(u.href,'url:'+u.origin+u.pathname);}catch(err){$('player-status').textContent=errorText(err);}};
$('subtitle').onchange=()=>{const f=$('subtitle').files[0];if(!f||!$('video').src)return;$('video').querySelectorAll('track').forEach(t=>t.remove());if(state.subtitleUrl)URL.revokeObjectURL(state.subtitleUrl);state.subtitleUrl=URL.createObjectURL(f);const track=node('track');track.kind='subtitles';track.label='Sous-titres';track.srclang='fr';track.src=state.subtitleUrl;track.default=true;$('video').append(track);};
const video=$('video');
video.onloadedmetadata=()=>{const at=Number(progress[state.sourceKey]);if(at>0&&at<video.duration-3)video.currentTime=at;$('player-status').textContent=at>0?'Reprise de lecture disponible.':'';};
video.ontimeupdate=()=>{if(Date.now()-state.lastSave>4000){state.lastSave=Date.now();persistPosition();}};
video.onpause=persistPosition;video.onended=persistPosition;
video.onerror=()=>{$('player-status').textContent='Lecture impossible : vérifiez la source, le format et les droits d’accès. Choisissez une autre source.';};
$('player').addEventListener('close',()=>{clearEmbed();clearMedia();});window.addEventListener('beforeunload',persistPosition);
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>close(b.dataset.close));
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>render(b.dataset.view));
$('search').onsubmit=e=>{e.preventDefault();const q=$('query').value.trim();if(q)render('search',q);};
$('settings').onclick=()=>show('config');$('hero-action').onclick=()=>show('config');$('demo').onclick=()=>openPlayer(demo,'','demo');
$('prime').onclick=()=>api.openPrime().catch(e=>status(errorText(e)));$('open-player').onclick=()=>openPlayer();
$('tmdb-help').onclick=()=>api.external('https://developer.themoviedb.org/docs/authentication-application').catch(e=>$('config-status').textContent=errorText(e));
async function setToken(value){$('config-status').textContent='Vérification…';try{const result=await api.setToken(value);state.ready=result.hasToken;$('token').value='';$('config-status').textContent=state.ready?'Jeton validé.':'Jeton supprimé.';await render('home');}catch(e){$('config-status').textContent=errorText(e);}}
$('token-form').onsubmit=e=>{e.preventDefault();setToken($('token').value);};$('remove-token').onclick=()=>setToken('');
(async()=>{try{const config=await api.config();state.ready=config.hasToken;if(!config.canSave)$('config-status').textContent='Le jeton restera en mémoire pour cette session.';}catch(e){status(errorText(e));}document.body.dataset.ready='true';render('home');})();
