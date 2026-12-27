"use strict";
const statuses={done:"Abgeschlossen",waiting:"Wartet",active:"In Arbeit",planned:"Geplant",blocked:"Blockiert",cancelled:"Abgebrochen"};
const phases=["Verstehen","Sichten","Bearbeiten und prüfen","Ergebnis"];
const make=(summary,steps=[])=>({summary,steps});
const stamp="2026-12-20T19:22:31.384Z";
const snapshot={title:"v9 · Projektstand 20.12.2026",status:"waiting",stage:2,updatedAt:stamp,
  note:"main 5724c0d: CI erfolgreich, Build & Deploy fehlgeschlagen. Die Release-Abnahme bleibt offen.",
  next:"PR-Artefaktprüfung auf den tatsächlich gebauten Commit binden und Freigabenachweise ergänzen.",
  phases:[
    make("v9, iVDJ 46–56 und die Blue-Dimension-Sites getrennt prüfen."),
    make("14 Claims, vier erfasste Archivbelege, 35 Graphknoten und 39 Kanten auf main."),
    make("Der Kandidaten-Artefaktcheck meldet artifact source commit mismatch.",[{title:"Fehlgeschlagener Artefaktcheck",url:"https://github.com/MarcelRaschke/djjessejay.ch/actions/runs/50655079228/job/156305060173"}]),
    make("Kein v9-RC-Release und keine signierte Live-Abnahme nachgewiesen.",[{title:"Release-Übersicht",url:"https://github.com/MarcelRaschke/djjessejay.ch/releases"}])
  ]};
const demos=[
  {title:"Beispiel · In Arbeit",status:"active",stage:2,note:"Simulation: Quelldateien werden miteinander verglichen.",next:"Vergleich abschliessen und Ergebnis festhalten.",phases:[make("Umfang erfasst."),make("Zwei Dateien ausgewählt."),make("Beispiel für eine aktive Prüfung, keine echte Hintergrundarbeit."),make("In diesem Beispiel liegt noch kein Ergebnis vor.")]},
  {title:"Beispiel · Wartet",status:"waiting",stage:1,note:"Simulation: Der Zugriff auf die Staging-Umgebung fehlt.",next:"Auf die Adresse der isolierten Umgebung warten.",phases:[make("Ziel ist ein isolierter A/B-Test."),make("Staging-Adresse noch nicht vorhanden."),make("Test wurde nicht gestartet."),make("Noch kein Testresultat.")]},
  {title:"Beispiel · Blockiert",status:"blocked",stage:2,note:"Simulation: Die Prüfsumme stimmt nicht. Die Freigabe bleibt gesperrt.",next:"Abweichende Datei überprüfen; nichts freigeben.",phases:[make("Bytegenaue Freigabeprüfung."),make("Manifest und Datei liegen vor."),make("Hash-Vergleich ist fehlgeschlagen."),make("Keine Freigabe erteilt.")]}
];
const el=id=>document.getElementById(id);
const toggles=[...document.querySelectorAll("[data-stage]")];
const when=iso=>new Intl.DateTimeFormat("de-CH",{timeZone:"Europe/Zurich",dateStyle:"medium",timeStyle:"short"}).format(new Date(iso))+" Zürich";
let imported=null,selected=0,station=snapshot.stage;
const options=()=>[{data:snapshot,mode:"snapshot",label:"Projektstand · 20.12.2026"},...demos.map(d=>({data:d,mode:"demo",label:d.title})),...(imported?[{data:imported,mode:"import",label:"Import · "+imported.title}]:[])];
function select(index){selected=index;station=options()[index].data.stage??0;render();}
function render(){
  const all=options(), {data:d,mode}=all[selected];
  el("mode").textContent={snapshot:"Offline-Snapshot",demo:"Simulation",import:"Lokaler Import",live:"Dot-Aktivität"}[mode];
  el("sourceHint").textContent=mode==="live"?"Quelle: Dot-Aktivität · Thema aktualisiert: "+when(d.updatedAt)+". Kein Live-Ticker.":mode==="demo"?"Testfall. Zeigt keine echte Aktivität.":d.updatedAt?"Erfasst: "+when(d.updatedAt)+". Nicht live.":"Erfassungszeit unbekannt. Nicht live.";
  el("status").textContent=statuses[d.status];el("status").dataset.kind=d.status;
  el("taskTitle").textContent=d.title;el("taskNote").textContent=d.note;el("next").textContent=d.next;
  toggles.forEach(b=>{const i=Number(b.dataset.stage);b.setAttribute("aria-pressed",String(i===station));b.dataset.current=String(i===d.stage)});
  el("phaseLabel").textContent=station===d.stage?({snapshot:"Letzter belegter Schritt",demo:"Simulierte Station",import:"Im Import markierte Station",live:"Letzter belegter Schritt"}[mode]):"Stationsdetails";
  el("phase").textContent=phases[station];el("phaseNote").textContent=d.phases[station].summary;
  const list=el("evidence"); list.replaceChildren();
  const evidenceSteps=d.phases[station].steps;
  const empty=el("evidenceEmpty");
  el("stationDetail").dataset.hasEvidence=String(evidenceSteps.length>0);
  empty.hidden=evidenceSteps.length>0;
  empty.textContent=mode==="demo"?"Simulation: keine echten Belege.":mode==="live"?"Für diese Station sind keine Aktivitätsschritte erfasst.":"Für diese Station sind keine Belege hinterlegt.";
  evidenceSteps.forEach(s=>{
    const item=document.createElement("li"),name=document.createElement("strong");
    if(s.url){const a=document.createElement("a");a.href=s.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=s.title;name.append(a)}else{name.textContent=s.title}
    item.append(name);
    if(s.at){const time=document.createElement("time");time.dateTime=s.at;time.textContent=when(s.at);item.append(time)}
    list.append(item);
  });
  if(el("choices").children.length!==all.length){el("choices").replaceChildren();all.forEach((o,i)=>{const b=document.createElement("button");b.className="pick";b.type="button";b.addEventListener("click",()=>select(i));el("choices").append(b)})}
  [...el("choices").children].forEach((b,i)=>{b.textContent=all[i].label;b.setAttribute("aria-pressed",String(i===selected))});
  el("reset").hidden=!imported;updateFeedLabel();
}
toggles.forEach(b=>b.addEventListener("click",()=>{station=Number(b.dataset.stage);render()}));
function validate(d){
  const str=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
  const date=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)&&Number.isFinite(Date.parse(v));
  if(!d||d.schemaVersion!==1||!str(d.title,120)||!Object.hasOwn(statuses,d.status)||!Number.isInteger(d.stage)||d.stage<0||d.stage>3||!str(d.note,700)||!str(d.next,700)|| (d.updatedAt!=null&&!date(d.updatedAt))||!Array.isArray(d.phases)||d.phases.length!==4) throw new Error("Erwartet wird ein Snapshot im Format der Beispiel-JSON.");
  for(const p of d.phases){
    if(!p||!str(p.summary,700)||!Array.isArray(p.steps)||p.steps.length>10) throw new Error("Jede Station braucht eine Beschreibung und höchstens zehn Belege.");
    for(const s of p.steps){
      if(!s||!str(s.title,140)||(s.at!=null&&!date(s.at))) throw new Error("Ungültiger Beleg.");
      if(s.url!=null){let url;try{url=new URL(s.url)}catch{throw new Error("Ungültiger Beleglink.")}if(url.protocol!=="https:"||url.username||url.password||s.url.length>1000)throw new Error("Beleglinks müssen HTTPS-Adressen sein.")}
    }
  }
  return d;
}
el("import").addEventListener("click",()=>el("file").click());
el("file").addEventListener("change",async e=>{const f=e.target.files[0];if(!f)return;try{
  if(f.size>65536)throw new Error("Die Datei ist grösser als 64 KiB.");
  imported=validate(JSON.parse(await f.text()));select(options().length-1);el("feedback").textContent="Snapshot lokal geladen. Es wurden keine Daten übertragen.";
}catch(err){el("feedback").textContent="Nicht geladen: "+err.message}finally{e.target.value=""}});
el("reset").addEventListener("click",()=>{imported=null;select(0);el("feedback").textContent="Import verworfen.";el("import").focus()});
el("export").addEventListener("click",()=>{const d={schemaVersion:1,...demos[1]};const url=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)+"\n"],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="djjj-beispiel-snapshot.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);el("feedback").textContent="Beispiel-JSON zum Download bereitgestellt."});
// Der Live-Abgleich der Vorlage (/api/activity) ist nicht Teil dieser Seite.
function updateFeedLabel(){
  el("feedStatus").textContent="Dot-Aktivität ist auf dieser Seite nicht angebunden. Projektstand und Simulation sind verfügbar.";
}
render();

const collectibleCards = [...document.querySelectorAll("[data-collectible]")];
const favoritesKey = "signalkonsole.collectibles.v1";
const allCollectibles = el("collectibles-all");
const savedCollectibles = el("collectibles-saved");
const goldenSections = [...document.querySelectorAll("[data-golden-chapter]")];
const goldenSeries = el("golden-goal-100");
let openBeforeSaved = [];
let savedOnly = false;
let favoriteIds = new Set();
try {
  const stored = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
  if (Array.isArray(stored)) {
    favoriteIds = new Set(collectibleCards.map(card => card.dataset.collectible).filter(id => stored.includes(id)));
  }
} catch {}

function renderCollectibles() {
  collectibleCards.forEach(card => {
    const saved = favoriteIds.has(card.dataset.collectible);
    card.hidden = savedOnly && !saved;
    card.querySelector(".collectible-save").setAttribute("aria-pressed", String(saved));
  });
  let visibleGolden = 0;
  goldenSections.forEach(section => {
    const hasCards = [...section.querySelectorAll("[data-collectible]")].some(card => !card.hidden);
    section.hidden = !hasCards;
    if (savedOnly && hasCards) section.open = true;
    if (hasCards) visibleGolden++;
  });
  goldenSeries.hidden = visibleGolden === 0;
  allCollectibles.setAttribute("aria-pressed", String(!savedOnly));
  savedCollectibles.setAttribute("aria-pressed", String(savedOnly));
  el("collectibles-count").textContent = favoriteIds.size;
  el("collectibles-empty").hidden = !savedOnly || favoriteIds.size > 0;
}

allCollectibles.addEventListener("click", () => {
  if (savedOnly) goldenSections.forEach((section, i) => {section.open = openBeforeSaved[i];});
  savedOnly = false;
  renderCollectibles();
});
savedCollectibles.addEventListener("click", () => {
  if (!savedOnly) openBeforeSaved = goldenSections.map(section => section.open);
  savedOnly = true;
  renderCollectibles();
});
collectibleCards.forEach(card => {
  const button = card.querySelector(".collectible-save");
  button.addEventListener("click", () => {
    const id = card.dataset.collectible;
    if (!favoriteIds.delete(id)) favoriteIds.add(id);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify([...favoriteIds]));
    } catch {}
    renderCollectibles();
    if (card.hidden) savedCollectibles.focus();
  });
});
renderCollectibles();
