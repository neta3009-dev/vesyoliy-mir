/* Фигурные пазлы: оригинальные силуэты, полигональные вырезы,
   перетаскивание и выбор касанием. Классический режим не меняется. */
var PZ_LEVEL = null;
var SP = { puzzle:null, image:null, ready:false, placed:[], selected:null, drag:null, token:0, hint:false, order:[] };
function spEl(id) { return document.getElementById(id); }
function spSafe(fn) { try { fn(); } catch(e) {} }

function pzShowLevels() {
  PZ_LEVEL = null;
  spEl('puzzle-select-title').textContent = '🧩 Пазлы';
  var grid = spEl('puzzle-select-grid');
  grid.className = 'puzzle-select-grid puzzle-level-grid';
  grid.innerHTML = '';
  [
    {n:4,icon:'🧩',label:'Лёгкие',bg:'#ffe0a6'},
    {n:6,icon:'🐾',label:'Силуэты',bg:'#d5efc8'},
    {n:16,icon:'🦁',label:'Посложнее',bg:'#f9d6ba'},
    {n:20,icon:'🐉',label:'Мастера',bg:'#dfd0f5'}
  ].forEach(function(level) {
    var card = document.createElement('button');
    card.type = 'button'; card.className = 'puzzle-level-card'; card.style.background = level.bg;
    var icon = document.createElement('span'); icon.className = 'puzzle-level-icon'; icon.textContent = level.icon;
    var title = document.createElement('strong'); title.textContent = level.n + (level.n === 4 ? ' детали' : ' деталей');
    var sub = document.createElement('span'); sub.textContent = level.label;
    card.appendChild(icon); card.appendChild(title); card.appendChild(sub);
    card.addEventListener('click',function(){ spSafe(tapSound); pzShowChoices(level.n); });
    grid.appendChild(card);
  });
}
function pzShowChoices(level) {
  PZ_LEVEL = level;
  spEl('puzzle-select-title').textContent = level === 4 ? '4 детали' : level+' деталей';
  var grid = spEl('puzzle-select-grid');
  grid.className = 'puzzle-select-grid'; grid.innerHTML = '';
  if(level === 4) { renderClassicPuzzleChoices(); return; }
  SILHOUETTE_PUZZLES.filter(function(p){return p.level===level;}).forEach(function(p){
    var el = document.createElement('button');
    el.type='button'; el.className='puzzle-option-card sp-choice'; el.style.background=p.bg;
    var image = document.createElement('img'); image.className='sp-choice-img'; image.src=p.img; image.alt='';
    var label=document.createElement('span'); label.className='sp-choice-name'; label.textContent=p.emoji+' '+p.name;
    el.appendChild(image);el.appendChild(label);
    el.addEventListener('click',function(){spSafe(stopAllAudio);spSafe(tapSound);spOpen(p);});
    grid.appendChild(el);
  });
}
function spPath(ctx,poly) {
  ctx.beginPath();ctx.moveTo(poly[0][0],poly[0][1]);
  for(var i=1;i<poly.length;i++)ctx.lineTo(poly[i][0],poly[i][1]);
  ctx.closePath();
}
function spPieceCanvas(piece) {
  var canvas=document.createElement('canvas'),box=piece.box;
  canvas.width=box[2];canvas.height=box[3];
  var ctx=canvas.getContext('2d');
  ctx.save();ctx.translate(-box[0],-box[1]);spPath(ctx,piece.poly);ctx.clip();
  ctx.drawImage(SP.image,0,0,512,512);ctx.restore(); return canvas;
}
function spDrawBoard() {
  var board=spEl('sp-board-canvas'),ctx=board.getContext('2d');
  ctx.clearRect(0,0,512,512);
  if(!SP.ready)return;
  if(SP.placed.length===SP.puzzle.level){ctx.drawImage(SP.image,0,0,512,512);return;}
  SP.placed.forEach(function(id){ctx.save();spPath(ctx,SP.puzzle.pieces[id].poly);ctx.clip();ctx.drawImage(SP.image,0,0,512,512);ctx.restore();});
}
function spUpdateStatus(message) {
  spEl('sp-progress').textContent=SP.placed.length+' / '+SP.puzzle.level;
  spEl('sp-message').textContent=message || (SP.selected!==null?'Выбери место на силуэте':'Перетащи деталь или нажми на неё');
  spEl('sp-hint').setAttribute('aria-pressed',SP.hint?'true':'false');
  spEl('sp-hint').textContent=SP.hint?'Скрыть подсказку':'Подсказка';
  spEl('sp-stage').classList.toggle('with-hint',SP.hint);
}
function spSelect(id) {
  SP.selected=id;
  var buttons=spEl('sp-tray').querySelectorAll('.sp-piece');
  for(var i=0;i<buttons.length;i++)buttons[i].classList.toggle('sp-selected',Number(buttons[i].getAttribute('data-piece'))===id);
  spUpdateStatus();
}
function spRenderTray() {
  var tray=spEl('sp-tray');tray.innerHTML='';
  tray.setAttribute('data-level',String(SP.puzzle.level));
  SP.order.forEach(function(id) {
    if(SP.placed.indexOf(id)!==-1)return;
    var button=document.createElement('button');
    button.type='button';button.className='sp-piece'+(SP.selected===id?' sp-selected':'');
    button.setAttribute('data-piece',String(id));button.setAttribute('aria-label','Деталь '+(id+1));
    button.appendChild(spPieceCanvas(SP.puzzle.pieces[id]));
    if(window.PointerEvent) button.addEventListener('pointerdown',function(e){if(e.button!==undefined&&e.button!==0)return;spBegin(id,e.clientX,e.clientY,e.pointerId);e.preventDefault();});
    else {
      button.addEventListener('touchstart',function(e){if(e.touches.length!==1)return;var t=e.touches[0];spBegin(id,t.clientX,t.clientY,t.identifier);e.preventDefault();},{passive:false});
      button.addEventListener('mousedown',function(e){if(e.button===0){spBegin(id,e.clientX,e.clientY,'mouse');e.preventDefault();}});
    }
    button.addEventListener('click',function(){ if(SP.drag===null&&SP.placed.indexOf(id)===-1)spSelect(id); });
    tray.appendChild(button);
  });
}
function spOpen(puzzle) {
  spLeave(); SP.puzzle=puzzle; SP.ready=false; SP.image=new Image(); SP.placed=[];SP.selected=null;SP.hint=false;
  SP.order=puzzle.pieces.map(function(p){return p.id;});pzShuffle(SP.order);
  var token=SP.token;
  spEl('sp-title').textContent=puzzle.name;
  spEl('sp-stage').style.background=puzzle.bg;
  spEl('sp-shadow').src=puzzle.img;
  spEl('sp-shadow').alt='Силуэт: '+puzzle.name;
  spEl('sp-tray').innerHTML='';spEl('sp-win').hidden=true;spEl('sp-retry').hidden=true;
  spEl('sp-hint').disabled=true;spUpdateStatus('Загружаем картинку…');spDrawBoard();
  showScreen('screen-silhouette-play');
  SP.image.onload=function(){if(token!==SP.token)return;SP.ready=true;spEl('sp-hint').disabled=false;spRenderTray();spDrawBoard();spUpdateStatus();};
  SP.image.onerror=function(){if(token!==SP.token)return;spUpdateStatus('Картинка не загрузилась');spEl('sp-retry').hidden=false;};
  SP.image.src=puzzle.img;
}
function spLeave() {
  SP.token++;spClearDrag();SP.ready=false;SP.selected=null;
}
function spClearDrag() {
  if(SP.drag && SP.drag.ghost && SP.drag.ghost.parentNode)SP.drag.ghost.parentNode.removeChild(SP.drag.ghost);
  SP.drag=null;
}
function spBegin(id,x,y,pointer) {
  if(!SP.ready||SP.drag||SP.placed.indexOf(id)!==-1)return;
  spSelect(id);
  SP.drag={id:id,x:x,y:y,pointer:pointer,moved:false,ghost:null};
  spSafe(tapSound);
}
function spMove(x,y,pointer) {
  var d=SP.drag;if(!d||d.pointer!==pointer)return false;
  if(!d.moved&&Math.hypot(x-d.x,y-d.y)<7)return false;
  var piece=SP.puzzle.pieces[d.id],box=piece.box,rect=spEl('sp-board').getBoundingClientRect();
  var scale=rect.width/512;
  if(!d.moved){d.moved=true;d.ghost=spPieceCanvas(piece);d.ghost.className='sp-drag-ghost';document.body.appendChild(d.ghost);}
  var g=d.ghost;g.style.width=box[2]*scale+'px';g.style.height=box[3]*scale+'px';
  g.style.left=x-(piece.center[0]-box[0])*scale+'px';g.style.top=y-(piece.center[1]-box[1])*scale+'px';
  return true;
}
function spPointIn(poly,x,y) {
  var inside=false;
  for(var i=0,j=poly.length-1;i<poly.length;j=i++){
    var a=poly[i],b=poly[j];
    if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))inside=!inside;
  }
  return inside;
}
function spHit(piece,x,y) {
  if(x<0||y<0||x>512||y>512)return false;
  var b=piece.box, tolerance=SP.puzzle.level===6?25:15;
  // Snap within the actual fragment's painted bounds; allow a little error.
  var inBox=x>=b[0]-tolerance&&x<=b[0]+b[2]+tolerance&&y>=b[1]-tolerance&&y<=b[1]+b[3]+tolerance;
  return inBox&&(spPointIn(piece.poly,x,y)||Math.hypot(x-piece.center[0],y-piece.center[1])<tolerance);
}
function spTryPlace(id,clientX,clientY) {
  if(!SP.ready||SP.placed.indexOf(id)!==-1)return false;
  var rect=spEl('sp-board').getBoundingClientRect(),x=(clientX-rect.left)*512/rect.width,y=(clientY-rect.top)*512/rect.height;
  if(!spHit(SP.puzzle.pieces[id],x,y)){spUpdateStatus('Попробуй другое место');return false;}
  SP.placed.push(id);SP.selected=null;spDrawBoard();spRenderTray();spSafe(function(){tone(440+SP.placed.length*24,.2,'triangle',.22);});
  if(SP.placed.length===SP.puzzle.level){
    spUpdateStatus('Молодец! Пазл собран! ⭐'); spEl('sp-win').hidden=false;spEl('sp-hint').disabled=true;
    spSafe(successSound);spSafe(function(){launchConfetti(100);});spSafe(function(){playClip('snd_pz_win',undefined,'Ура! Пазл собран! Молодец!');});
  } else spUpdateStatus('Отлично! Найди место следующей детали');
  return true;
}
function spEnd(x,y,pointer,cancelled) {
  var d=SP.drag;if(!d||d.pointer!==pointer)return;
  var moved=d.moved,id=d.id;spClearDrag();
  if(!cancelled&&moved)spTryPlace(id,x,y);
}
function spBind() {
  var board=spEl('sp-board');
  board.addEventListener('click',function(e){if(SP.selected!==null&&!SP.drag)spTryPlace(SP.selected,e.clientX,e.clientY);});
  spEl('sp-hint').addEventListener('click',function(){if(!SP.ready||SP.placed.length===SP.puzzle.level)return;SP.hint=!SP.hint;spUpdateStatus();});
  spEl('sp-restart').addEventListener('click',function(){if(SP.puzzle)spOpen(SP.puzzle);});
  spEl('sp-retry').addEventListener('click',function(){if(SP.puzzle)spOpen(SP.puzzle);});
  if(window.PointerEvent){
    document.addEventListener('pointermove',function(e){if(spMove(e.clientX,e.clientY,e.pointerId))e.preventDefault();},{passive:false});
    document.addEventListener('pointerup',function(e){spEnd(e.clientX,e.clientY,e.pointerId,false);});
    document.addEventListener('pointercancel',function(e){spEnd(e.clientX,e.clientY,e.pointerId,true);});
  }else{
    document.addEventListener('touchmove',function(e){for(var i=0;i<e.changedTouches.length;i++){var t=e.changedTouches[i];if(spMove(t.clientX,t.clientY,t.identifier))e.preventDefault();}},{passive:false});
    document.addEventListener('touchend',function(e){for(var i=0;i<e.changedTouches.length;i++){var t=e.changedTouches[i];spEnd(t.clientX,t.clientY,t.identifier,false);}});
    document.addEventListener('touchcancel',function(e){spClearDrag();});
    document.addEventListener('mousemove',function(e){spMove(e.clientX,e.clientY,'mouse');});
    document.addEventListener('mouseup',function(e){spEnd(e.clientX,e.clientY,'mouse',false);});
  }
  window.addEventListener('blur',spClearDrag);
}
spBind();
