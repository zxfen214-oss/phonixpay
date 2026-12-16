import {serviceRpc,constantTimeEqual} from '../_shared/integrationRpc.ts';
type Job={id:string;lease:string;side:'buy'|'sell';username:string;company:string;shares:number;total:string};
function amount(value:string){const [whole,fraction]=value.split('.');return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction&&Number(fraction)?'.'+fraction:'');}
function webhook(name:string){const value=Deno.env.get(name);if(!value)return null;try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='discord.com'&&/^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(u.pathname)&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash?u:null;}catch{return null;}}
Deno.serve(async req=>{
 const secret=Deno.env.get('STOCK_DISPATCH_SECRET');
 if(req.method!=='POST'||!secret||!(await constantTimeEqual(req.headers.get('x-stock-dispatch-secret')||'',secret)))return new Response('Unauthorized',{status:401});
 const buy=webhook('STOCK_BUY_WEBHOOK_URL'),sell=webhook('STOCK_SELL_WEBHOOK_URL');
 if(!buy||!sell)return new Response('Not configured',{status:503});
 try{
  const jobs=await serviceRpc('phonix_stock_notifications_claim',{}) as Job[];let sent=0;
  for(const job of jobs){let ok=false;try{
   const content=job.side==='buy'?`${job.username} just bought ${job.shares} shares of ${job.company} for $${amount(job.total)}.`:`${job.username} sold ${job.company}'s stock for $${amount(job.total)}.`;
   const url=new URL(job.side==='buy'?buy:sell);url.searchParams.set('wait','true');
   const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content,allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(8000),redirect:'error'});ok=response.ok;
  }catch{/* Retry through outbox; never log webhook URLs. */}
  await serviceRpc('phonix_stock_notifications_ack',{p_id:job.id,p_lease:job.lease,p_sent:ok});if(ok)sent++;
  }
  return Response.json({claimed:jobs.length,sent},{headers:{'Cache-Control':'no-store'}});
 }catch{return new Response('Dispatch temporarily unavailable',{status:503});}
});
