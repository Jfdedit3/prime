'use strict';
// URL conventions documented in madireis/vidsrc-wrapper (src/lib/providers.ts).
// These are external services; inclusion does not imply licensing or availability.
(function(root){
  const list=Object.freeze([
    {id:'vidsrc',name:'VidSrc',origin:'https://vidsrc.me'},
    {id:'superembed',name:'SuperEmbed',origin:'https://multiembed.mov'},
    {id:'2embed',name:'2Embed',origin:'https://www.2embed.cc'},
    {id:'vidsrc_embed',name:'VidSrc Pro',origin:'https://vidsrc-embed.ru'},
    {id:'godrive',name:'GoDrive',origin:'https://godriveplayer.com'}
  ].map(Object.freeze));
  function build(providerId,item,episode=''){
    const p=list.find(x=>x.id===providerId);
    if(!p||!item||!['movie','tv'].includes(item.type)||!Number.isSafeInteger(item.id)||item.id<=0)return null;
    const tv=item.type==='tv';
    const match=tv?/^S(\d+)E([1-9]\d*)$/.exec(episode):null;
    if(tv&&(!match||!Number.isSafeInteger(Number(match[1]))||!Number.isSafeInteger(Number(match[2]))))return null;
    const id=String(item.id),s=match?.[1],e=match?.[2];
    let u;
    switch(p.id){
      case 'vidsrc':case 'vidsrc_embed':
        u=new URL('/embed/'+item.type,p.origin);u.searchParams.set('tmdb',id);
        if(tv){u.searchParams.set('season',s);u.searchParams.set('episode',e);}break;
      case 'superembed':
        u=new URL('/',p.origin);u.searchParams.set('video_id',id);u.searchParams.set('tmdb','1');
        if(tv){u.searchParams.set('s',s);u.searchParams.set('e',e);}break;
      case '2embed':
        u=new URL(tv?'/embedtv/'+id+'&s='+s+'&e='+e:'/embed/'+id,p.origin);break;
      case 'godrive':
        u=new URL('/player.php',p.origin);u.searchParams.set('tmdb',id);
        if(tv){u.searchParams.set('type','series');u.searchParams.set('season',s);u.searchParams.set('episode',e);}break;
    }
    return u.href;
  }
  const api=Object.freeze({list,build});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PrimeProviders=api;
})(typeof window==='object'?window:globalThis);
