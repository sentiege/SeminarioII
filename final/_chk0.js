const total=20;
const searchInput=document.getElementById('searchInput');
const toggleHlBtn=document.getElementById('toggleHlBtn');
const toggleThemeBtn=document.getElementById('toggleThemeBtn');
const progressText=document.getElementById('progressText');
function updateProgress(){
  const done=JSON.parse(localStorage.getItem('studiedLessons')||'[]');
  progressText.textContent=`Progreso: ${done.length} / ${total} lecciones`;
  document.querySelectorAll('.studied-cb').forEach(cb=>{
    const num=Number(cb.dataset.num);const isDone=done.includes(num);
    cb.checked=isDone;
    const navCheck=document.getElementById(`check-nav-${num}`);
    if(navCheck)navCheck.textContent=isDone?'✓':'';
  });
}
document.querySelectorAll('.studied-cb').forEach(cb=>{
  cb.addEventListener('change',()=>{
    let done=JSON.parse(localStorage.getItem('studiedLessons')||'[]');
    const num=Number(cb.dataset.num);
    if(cb.checked&&!done.includes(num))done.push(num);
    if(!cb.checked)done=done.filter(x=>x!==num);
    localStorage.setItem('studiedLessons',JSON.stringify(done));
    updateProgress();
  });
});
searchInput.addEventListener('input',()=>{
  const q=searchInput.value.trim().toLowerCase();
  document.querySelectorAll('.lesson-card').forEach(card=>{
    const match=!q||card.textContent.toLowerCase().includes(q);
    card.style.display=match?'':'none';
  });
});
toggleHlBtn.addEventListener('click',()=>{
  document.body.classList.toggle('no-hl');
  toggleHlBtn.textContent=document.body.classList.contains('no-hl')?'Resaltado: OFF':'Resaltado: ON';
});
toggleThemeBtn.addEventListener('click',()=>{
  document.body.classList.toggle('dark');
  toggleThemeBtn.textContent=document.body.classList.contains('dark')?'☀️ Modo claro':'🌙 Modo oscuro';
});
updateProgress();