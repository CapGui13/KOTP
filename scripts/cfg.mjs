import {KEY, github} from './manual-pp.mjs?v=4';
const form=document.querySelector('#config');
const input=document.querySelector('#token');
const save=document.querySelector('#save');
const remove=document.querySelector('#remove');
const state=document.querySelector('#state');
const feedback=document.querySelector('#feedback');
function refresh() {
  try {
    const has=Boolean(localStorage.getItem(KEY));
    state.textContent=has?'Un token est enregistré sur cet appareil.':'Aucun token enregistré sur cet appareil.';
    remove.disabled=!has;
  } catch {
    state.textContent='Stockage local indisponible.';
    save.disabled=true; remove.disabled=true;
  }
}
form.addEventListener('submit',async e=>{
  e.preventDefault();
  const candidate=input.value.trim();
  if(!candidate){feedback.textContent='Saisis un token GitHub.';return;}
  save.disabled=true;remove.disabled=true;feedback.textContent='Vérification du token…';
  try {
    await github('/actions/workflows/update-pp.yml',candidate);
    localStorage.setItem(KEY,candidate);
    input.value='';feedback.textContent='Token enregistré. Le bouton MAJ est activé.';
  } catch(e) {feedback.textContent=e instanceof Error?e.message:'Impossible de vérifier le token.';}
  finally {save.disabled=false;refresh();}
});
remove.addEventListener('click',()=>{
  try {localStorage.removeItem(KEY);input.value='';feedback.textContent='Token supprimé.';}
  catch {feedback.textContent='Impossible de supprimer le token.';}
  refresh();
});
refresh();
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)refresh();});
// Actualiser aussi le service worker lors d'une visite directe de la configuration.
if('serviceWorker' in navigator)navigator.serviceWorker.register('/KOTP/sw.js',{scope:'/KOTP/',updateViaCache:'none'}).catch(()=>{});
