
(function(){
  "use strict";
  const $ = s => document.querySelector(s);
  const store = {
    get cfg(){ try{return JSON.parse(localStorage.getItem('aiTutorCfg')||'{}');}catch(e){return {};} },
    set cfg(v){ localStorage.setItem('aiTutorCfg', JSON.stringify(v)); }
  };
  let cfg = store.cfg;
  if(!cfg.provider) cfg.provider = 'gemini';
  if(!cfg.model) cfg.model = 'gemini-3.8-flash';
  if(!cfg.base) cfg.base = 'https://api.groq.com/openai/v1';
  if(!cfg.ctx) cfg.ctx = 'lesson';
  let history = []; // {role:'user'|'assistant', text}
  let currentLesson = null;
  let streaming = false;

  // ---- track current lesson while scrolling ----
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => { if(en.isIntersecting) currentLesson = en.target; });
  }, {rootMargin:'-20% 0px -60% 0px', threshold:0});
  document.querySelectorAll('.lesson-card').forEach(c => io.observe(c));

  function lessonText(card){
    if(!card) return '';
    const t = card.textContent.replace(/\s+/g,' ').trim();
    return t.slice(0, 14000);
  }
  function buildContext(){
    if(cfg.ctx === 'all'){
      const cards = document.querySelectorAll('.lesson-card');
      let parts = [];
      let budget = 90000;
      cards.forEach(c => {
        if(budget <= 0) return;
        const t = lessonText(c);
        parts.push(t); budget -= t.length;
      });
      return 'MATERIAL COMPLETO DE ESTUDIO (20 lecciones):\n' + parts.join('\n\n---\n\n');
    }
    const card = currentLesson || document.querySelector('.lesson-card');
    const title = card ? (card.querySelector('.lesson-title')||{}).textContent : '';
    return 'LECCIÓN ACTUAL: ' + title + '\n\n' + lessonText(card);
  }

  const SYS = 'Eres un tutor académico paraguayo que ayuda a estudiar el material de "Movimientos Sociales" (nivel universitario). ' +
    'Responde SIEMPRE en español, de forma clara y estructurada. Basate en el material de estudio provisto como contexto. ' +
    'Si la pregunta no está en el material, puedes ampliar con conocimiento general, pero indícalo. ' +
    'Usa negritas **asi**, listas con guiones y pasos numerados cuando ayude. Sé conciso pero completo.';

  function userTurns(){
    const out = history.slice(-12).map(m => ({role:m.role, text:m.text}));
    return out;
  }

  async function* sseLines(res){
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while(true){
      const {done, value} = await reader.read();
      if(done) break;
      buf += dec.decode(value, {stream:true});
      const parts = buf.split('\n');
      buf = parts.pop();
      for(const p of parts){ const l = p.trim(); if(l.startsWith('data:')) yield l.slice(5).trim(); }
    }
    if(buf.trim().startsWith('data:')) yield buf.trim().slice(5).trim();
  }

  async function streamGemini(onChunk){
    const key = cfg.key;
    const contents = userTurns().map(m => ({role: m.role==='assistant'?'model':'user', parts:[{text:m.text}]}));
    const sys = SYS + '\n\n=== CONTEXTO DEL MATERIAL ===\n' + buildContext();
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cfg.model) + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(key);
    const res = await fetch(url, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({contents, systemInstruction:{parts:[{text:sys}]}})
    });
    if(!res.ok){
      const err = await res.text();
      throw new Error('Gemini ' + res.status + ': ' + (err.slice(0,300) || res.statusText));
    }
    let acc = '';
    for await (const d of sseLines(res)){
      if(d === '[DONE]') break;
      try{
        const j = JSON.parse(d);
        const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
        if(parts) for(const p of parts){ if(p.text){ acc += p.text; onChunk(acc); } }
      }catch(e){}
    }
    return acc;
  }

  async function streamOpenAI(onChunk){
    const messages = [{role:'system', content: SYS + '\n\n=== CONTEXTO DEL MATERIAL ===\n' + buildContext()}]
      .concat(userTurns().map(m => ({role:m.role, content:m.text})));
    const res = await fetch(cfg.base.replace(/\/$/,'') + '/chat/completions', {
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer ' + cfg.key},
      body: JSON.stringify({model: cfg.model, messages, stream:true})
    });
    if(!res.ok){
      const err = await res.text();
      throw new Error('API ' + res.status + ': ' + (err.slice(0,300) || res.statusText));
    }
    let acc = '';
    for await (const d of sseLines(res)){
      if(d === '[DONE]') break;
      try{
        const j = JSON.parse(d);
        const delta = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if(delta){ acc += delta; onChunk(acc); }
      }catch(e){}
    }
    return acc;
  }

  function esc(t){ const d=document.createElement('div'); d.textContent=t; return d.innerHTML; }
  function fmt(t){
    let e = esc(t);
    e = e.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
    e = e.replace(/^#{1,4}\s*(.+)$/gm,'<strong>$1</strong>');
    e = e.replace(/^[-*•]\s+(.*)$/gm,'&bull; $1');
    return e;
  }

  function addMsg(role, text){
    const box = $('#aiMsgs');
    const div = document.createElement('div');
    div.className = 'ai-msg ' + (role==='user'?'ai-user':'ai-bot');
    div.innerHTML = fmt(text);
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    return div;
  }

  async function send(text){
    if(streaming || !text.trim()) return;
    if(!cfg.key){ openSettings(); addMsg('assistant','⚠️ Primero configurá tu API key (es gratis). Para Gemini: aistudio.google.com → "Get API key".'); return; }
    history.push({role:'user', text});
    addMsg('user', text);
    const input = $('#aiInput'); input.value='';
    const bot = addMsg('assistant','…');
    streaming = true;
    $('#aiSend').disabled = true;
    try{
      const fn = cfg.provider==='gemini' ? streamGemini : streamOpenAI;
      const final = await fn(acc => { bot.innerHTML = fmt(acc); $('#aiMsgs').scrollTop = 1e9; });
      bot.innerHTML = fmt(final || '(sin respuesta)');
      history.push({role:'assistant', text: final});
    }catch(err){
      let m = String(err.message||err);
      if(/401|403|API key/i.test(m)) m = '❌ API key inválida o sin permiso. Revisá la configuración (⚙️). ' + m;
      else if(/429|rate|quota/i.test(m)) m = '⏳ Alcanzaste el límite de la capa gratuita. Esperá un momento y reintentá. ' + m;
      bot.innerHTML = '<span class="ai-err">'+esc(m)+'</span>';
      history.pop();
    }finally{
      streaming = false;
      $('#aiSend').disabled = false;
    }
  }

  // ---- UI wiring ----
  function openSettings(){
    $('#aiProvider').value = cfg.provider;
    $('#aiKey').value = cfg.key || '';
    $('#aiModel').value = cfg.model || '';
    $('#aiBase').value = cfg.base || '';
    $('#aiCtxSel').value = cfg.ctx || 'lesson';
    updateProvUI();
    $('#aiSettings').style.display = 'flex';
  }
  function updateProvUI(){
    const gem = $('#aiProvider').value === 'gemini';
    $('#aiBaseRow').style.display = gem ? 'none' : 'block';
  }
  $('#aiFab').addEventListener('click', ()=>{
    const p = $('#aiPanel');
    const open = p.classList.toggle('open');
    $('#aiFab').textContent = open ? '✕' : '🤖';
    if(open && !$('#aiMsgs').children.length){
      addMsg('assistant','¡Hola! Soy tu tutor de Movimientos Sociales. Preguntame lo que quieras sobre la guía, pedime resúmenes, quizzes o explicaciones. Si es la primera vez, configuro gratis tu API key en ⚙️ (Gemini, sin tarjeta).');
    }
  });
  $('#aiGear').addEventListener('click', openSettings);
  $('#aiCloseSet').addEventListener('click', ()=> $('#aiSettings').style.display='none');
  $('#aiProvider').addEventListener('change', updateProvUI);
  $('#aiSave').addEventListener('click', ()=>{
    cfg.provider = $('#aiProvider').value;
    cfg.key = $('#aiKey').value.trim();
    cfg.model = $('#aiModel').value.trim() || 'gemini-3.8-flash';
    cfg.base = $('#aiBase').value.trim() || 'https://api.groq.com/openai/v1';
    cfg.ctx = $('#aiCtxSel').value;
    store.cfg = cfg;
    $('#aiSettings').style.display='none';
    addMsg('assistant','✅ Configuración guardada en este navegador. Ya podés chatear con la guía.');
  });
  $('#aiClear').addEventListener('click', ()=>{ history=[]; $('#aiMsgs').innerHTML=''; });
  $('#aiSend').addEventListener('click', ()=> send($('#aiInput').value));
  $('#aiInput').addEventListener('keydown', e => { if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); send($('#aiInput').value); } });
  document.querySelectorAll('.ai-chip').forEach(ch => ch.addEventListener('click', ()=> send(ch.dataset.prompt)));
})();
