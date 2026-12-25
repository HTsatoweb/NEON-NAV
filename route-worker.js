/* NEON NAV v68 — live-snapshot K-shortest route worker. */
 let offsets=null,to=null,weights=null,nodeCount=0,sliceMs=3,yieldMs=10;
 class Heap{constructor(){this.a=[];this.pos=new Int32Array(nodeCount);this.pos.fill(-1);}push(d,n){const a=this.a,old=this.pos[n];if(old>=0){if(a[old][0]<=d)return;let i=old;a[i][0]=d;while(i>0){const p=(i-1)>>1;if(a[p][0]<=d)break;a[i]=a[p];this.pos[a[i][1]]=i;i=p;}a[i]=[d,n];this.pos[n]=i;return;}let i=a.length;a.push([d,n]);while(i>0){const p=(i-1)>>1;if(a[p][0]<=d)break;a[i]=a[p];this.pos[a[i][1]]=i;i=p;}a[i]=[d,n];this.pos[n]=i;}pop(){const a=this.a;if(!a.length)return null;const root=a[0],last=a.pop();this.pos[root[1]]=-1;if(a.length){let i=0;while(true){const l=i*2+1,r=l+1;let m=i;if(l<a.length&&a[l][0]<last[0])m=l;if(r<a.length&&a[r][0]<(m===i?last[0]:a[l][0]))m=r;if(m===i)break;a[i]=a[m];this.pos[a[i][1]]=i;i=m;}a[i]=last;this.pos[last[1]]=i;}return root;}get size(){return this.a.length;}}
 async function solve(q){
  const start=q.start,target=q.target;if(start<0||target<0||start>=nodeCount||target>=nodeCount)return null;
  if(start===target)return {nodeIndices:[start],edgeIndices:[],cost:0};
  const blockedEdges=new Set(q.blockedEdges||[]),blockedNodes=new Set(q.blockedNodes||[]);
  if(blockedNodes.has(start)||blockedNodes.has(target))return null;
  const dist=new Float64Array(nodeCount);dist.fill(Infinity);
  const parentNode=new Int32Array(nodeCount);parentNode.fill(-1);
  const parentEdge=new Int32Array(nodeCount);parentEdge.fill(-1);
  const settled=new Uint8Array(nodeCount),heap=new Heap();dist[start]=0;heap.push(0,start);let sliceStarted=performance.now(),expanded=0;
  while(heap.size){
   const item=heap.pop();if(!item)break;const cost=item[0],u=item[1];
   if(settled[u]||cost!==dist[u])continue;settled[u]=1;if(u===target)break;
   for(let ei=offsets[u];ei<offsets[u+1];ei++){
    if(blockedEdges.has(ei))continue;const v=to[ei];if(blockedNodes.has(v)&&v!==target)continue;
    const nd=cost+weights[ei];if(nd<dist[v]-1e-9){dist[v]=nd;parentNode[v]=u;parentEdge[v]=ei;heap.push(nd,v);}
   }
   expanded++;if((expanded&63)===0&&performance.now()-sliceStarted>=sliceMs){await new Promise(resolve=>setTimeout(resolve,yieldMs));sliceStarted=performance.now();}
  }
  if(!Number.isFinite(dist[target]))return null;
  const nodeIndices=[target],edgeIndices=[];let cur=target,guard=0;
  while(cur!==start&&guard++<=nodeCount){const ei=parentEdge[cur],prev=parentNode[cur];if(ei<0||prev<0)return null;edgeIndices.push(ei);cur=prev;nodeIndices.push(cur);}
  if(cur!==start)return null;nodeIndices.reverse();edgeIndices.reverse();
  return {nodeIndices,edgeIndices,cost:dist[target]};
 }
 self.onmessage=async e=>{const q=e.data||{};try{if(q.type==='init'){offsets=q.offsets;to=q.to;weights=q.weights;nodeCount=offsets.length-1;sliceMs=Math.max(2,Number(q.sliceMs)||3);yieldMs=Math.max(0,Number(q.yieldMs)||10);self.postMessage({type:'ready',version:68});}else if(q.type==='solve'){const result=await solve(q);self.postMessage({type:'result',taskId:q.taskId,result});}}catch(err){self.postMessage({type:'result',taskId:q.taskId,error:String(err&&err.message||err)});}};
