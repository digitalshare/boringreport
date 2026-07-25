import { createWorker } from "tesseract.js";
import { strToU8, zipSync } from "fflate";
import { toPng } from "html-to-image";
import "./style.css";

type Layer = { top: number; bottom: number; description: string; group: string; pattern: string };
type Sample = { number: string; top: number; bottom: number; blows: string; nValue: string; moisture: string; density: string; lab: string };
type SievePoint = { size: number; passing: number };
type State = {
  report: "boring" | "sieve";
  project: string;
  subtitle: string;
  location: string;
  file: string;
  boring: string;
  elevation: string;
  water: string;
  completed: string;
  drawingDate: string;
  projectEngineer: string;
  fieldEngineer: string;
  draftedBy: string;
  holeDepth: number;
  figure: string;
  layers: Layer[];
  samples: Sample[];
  sampleId: string;
  sampleDepth: number;
  classification: string;
  mc: string;
  ll: string;
  pl: string;
  pi: string;
  gravel: number;
  sand: number;
  fines: number;
  sieve: SievePoint[];
};

const defaults: State = {
  report: "boring",
  project: "Highway Geotechnical Investigation",
  subtitle: "Proposed Improvements",
  location: "Frankfort, Kentucky",
  file: "24-001",
  boring: "B-1",
  elevation: "812.5 ft",
  water: "12.0 ft (static)",
  completed: "07-24-2026",
  drawingDate: "July 2026",
  projectEngineer: "J. Smith",
  fieldEngineer: "A. Lee",
  draftedBy: "C. Brown",
  holeDepth: 25,
  figure: "3",
  layers: [
    { top: 0, bottom: 1.5, description: "Asphalt pavement over crushed aggregate base", group: "PAVEMENT", pattern: "pavement" },
    { top: 1.5, bottom: 8, description: "Brown Clayey SILT (ML), stiff, moist", group: "FILL", pattern: "clay" },
    { top: 8, bottom: 17, description: "Tan Silty SAND (SM), medium dense, wet", group: "ALLUVIUM", pattern: "sand" },
    { top: 17, bottom: 25, description: "Gray Highly Weathered SHALE, soft to medium hard", group: "BEDROCK", pattern: "rock" }
  ],
  samples: [
    { number: "1", top: 1, bottom: 2.5, blows: "5-7-8", nValue: "15", moisture: "18", density: "104", lab: "LL=42, PI=18" },
    { number: "2", top: 5, bottom: 6.5, blows: "6-9-11", nValue: "20", moisture: "21", density: "101", lab: "" },
    { number: "3", top: 10, bottom: 11.5, blows: "4-6-8", nValue: "14", moisture: "24", density: "96", lab: "Gradation:\nGravel=8%\nSand=67%\nSilt/Clay=25%" },
    { number: "4", top: 15, bottom: 16.5, blows: "3-4-5", nValue: "9", moisture: "29", density: "89", lab: "" },
    { number: "5", top: 20, bottom: 21.5, blows: "50/4\"", nValue: "R", moisture: "15", density: "118", lab: "Rock core" }
  ],
  sampleId: "B-1 / S-3",
  sampleDepth: 10,
  classification: "Tan Silty SAND (SM) with Gravel",
  mc: "24",
  ll: "",
  pl: "",
  pi: "",
  gravel: 8,
  sand: 67,
  fines: 25,
  sieve: [
    { size: 25, passing: 100 }, { size: 19, passing: 96 }, { size: 9.5, passing: 91 },
    { size: 4.75, passing: 87 }, { size: 2, passing: 79 }, { size: 0.85, passing: 62 },
    { size: 0.425, passing: 45 }, { size: 0.25, passing: 36 }, { size: 0.15, passing: 30 },
    { size: 0.075, passing: 25 }
  ]
};

let state: State = structuredClone(defaults);
let activeTab: "project" | "layers" | "samples" | "sieve" | "import" = "project";
let ocrText = "";
let ocrProgress = "";

const app = document.querySelector<HTMLDivElement>("#app")!;
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (value: string, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const field = (label: string, key: keyof State, type = "text") =>
  `<label><span>${label}</span><input type="${type}" data-key="${key}" value="${esc(state[key])}"></label>`;

function render() {
  app.innerHTML = `
    <header class="topbar">
      <div class="brand"><span class="brand-mark">B</span><div><strong>BoringReport</strong><small>KYTC-oriented field & lab reporting</small></div></div>
      <div class="top-actions">
        <button class="ghost" id="load-demo">Load example</button>
        <button class="ghost" id="excel">Export Excel</button>
        <button class="primary" id="print">Export PDF</button>
      </div>
    </header>
    <main>
      <aside class="workspace">
        <div class="workspace-head">
          <div><p class="eyebrow">REPORT BUILDER</p><h1>${state.report === "boring" ? "Boring log" : "Grain-size report"}</h1></div>
          <div class="segmented">
            <button data-report="boring" class="${state.report === "boring" ? "active" : ""}">Boring</button>
            <button data-report="sieve" class="${state.report === "sieve" ? "active" : ""}">Sieve</button>
          </div>
        </div>
        <nav class="tabs">
          ${tabButton("project", "Project")}
          ${state.report === "boring" ? `${tabButton("layers", "Lithology")}${tabButton("samples", "Samples")}` : tabButton("sieve", "Sieve data")}
          ${tabButton("import", "Image import")}
        </nav>
        <section class="editor">${renderEditor()}</section>
      </aside>
      <section class="preview-shell">
        <div class="preview-toolbar"><span><i></i> Live preview</span><span>US Letter · ${state.report === "boring" ? "Depth scaled" : "ASTM semilog"}</span></div>
        <div class="paper-wrap">${state.report === "boring" ? renderBoringReport() : renderSieveReport()}</div>
      </section>
    </main>`;
  bindEvents();
}

function tabButton(tab: typeof activeTab, label: string) {
  return `<button data-tab="${tab}" class="${activeTab === tab ? "active" : ""}">${label}</button>`;
}

function renderEditor() {
  if (activeTab === "project") return `
    <div class="section-title"><h2>Project details</h2><p>Header information shared by both report formats.</p></div>
    <div class="form-grid">
      ${field("Project", "project")}${field("Subtitle", "subtitle")}${field("Location", "location")}
      ${field("File number", "file")}${field("Boring number", "boring")}${field("Surface elevation", "elevation")}
      ${field("Depth to water", "water")}${field("Date completed", "completed")}${field("Date of drawing", "drawingDate")}
      ${field("Project engineer", "projectEngineer")}${field("Field engineer", "fieldEngineer")}${field("Drafted by", "draftedBy")}
      ${field("Total hole depth (ft)", "holeDepth", "number")}${field("Figure", "figure")}
    </div>`;
  if (activeTab === "layers") return `
    <div class="section-title row"><div><h2>Lithology intervals</h2><p>Intervals should be consecutive from ground surface to BOH.</p></div><button class="small" id="add-layer">+ Add layer</button></div>
    <div class="cards">${state.layers.map((layer, i) => `
      <article class="data-card" data-layer="${i}">
        <div class="card-head"><strong>Layer ${i + 1}</strong><button class="icon danger" data-remove-layer="${i}" aria-label="Remove layer">×</button></div>
        <div class="triple"><label><span>Top (ft)</span><input data-l="${i}" data-prop="top" type="number" step=".1" value="${layer.top}"></label><label><span>Bottom (ft)</span><input data-l="${i}" data-prop="bottom" type="number" step=".1" value="${layer.bottom}"></label><label><span>Pattern</span><select data-l="${i}" data-prop="pattern">${["clay","sand","gravel","rock","pavement"].map(p => `<option ${layer.pattern === p ? "selected" : ""}>${p}</option>`)}</select></label></div>
        <label><span>Description</span><textarea data-l="${i}" data-prop="description">${esc(layer.description)}</textarea></label>
        <label><span>Geologic group / origin</span><input data-l="${i}" data-prop="group" value="${esc(layer.group)}"></label>
      </article>`).join("")}</div>`;
  if (activeTab === "samples") return `
    <div class="section-title row"><div><h2>Soil samples</h2><p>Enter sampled intervals, blow counts, and laboratory results.</p></div><button class="small" id="add-sample">+ Add sample</button></div>
    <div class="cards">${state.samples.map((sample, i) => `
      <article class="data-card">
        <div class="card-head"><strong>Sample ${esc(sample.number)}</strong><button class="icon danger" data-remove-sample="${i}" aria-label="Remove sample">×</button></div>
        <div class="triple">${sampleInput(i, "number", "Number")}${sampleInput(i, "top", "Top (ft)", "number")}${sampleInput(i, "bottom", "Bottom (ft)", "number")}</div>
        <div class="triple">${sampleInput(i, "blows", "6-in blows")}${sampleInput(i, "nValue", "N-value")}${sampleInput(i, "moisture", "Moisture %")}</div>
        <div class="double">${sampleInput(i, "density", "Dry density pcf")}<label><span>Lab results</span><textarea data-s="${i}" data-prop="lab">${esc(sample.lab)}</textarea></label></div>
      </article>`).join("")}</div>`;
  if (activeTab === "sieve") return `
    <div class="section-title"><h2>Grain-size distribution</h2><p>Particle size must be in millimeters; percent passing must decrease with size.</p></div>
    <div class="form-grid compact">
      ${field("Sample ID", "sampleId")}${field("Depth (ft)", "sampleDepth", "number")}${field("Classification", "classification")}
      ${field("Moisture %", "mc")}${field("LL", "ll")}${field("PL", "pl")}${field("PI", "pi")}
      ${field("Gravel %", "gravel", "number")}${field("Sand %", "sand", "number")}${field("Silt & clay %", "fines", "number")}
    </div>
    <div class="table-head"><strong>Sieve readings</strong><button class="small" id="add-sieve">+ Add row</button></div>
    <div class="sieve-table"><div class="th">Opening (mm)</div><div class="th">Percent passing</div><div></div>
      ${state.sieve.map((point, i) => `<input type="number" step="any" data-v="${i}" data-prop="size" value="${point.size}"><input type="number" min="0" max="100" step=".1" data-v="${i}" data-prop="passing" value="${point.passing}"><button class="icon danger" data-remove-sieve="${i}">×</button>`).join("")}
    </div>`;
  return `
    <div class="section-title"><h2>Import a log image</h2><p>OCR runs locally in this browser. Review all extracted values before issuing a report.</p></div>
    <label class="drop-zone" for="image-upload"><strong>Drop or choose a boring log image</strong><span>PNG, JPG, TIFF, or BMP · clear scans work best</span><input id="image-upload" type="file" accept="image/*"></label>
    ${ocrProgress ? `<div class="progress"><span></span>${esc(ocrProgress)}</div>` : ""}
    ${ocrText ? `<label><span>Recognized text</span><textarea class="ocr-text" id="ocr-text">${esc(ocrText)}</textarea></label><div class="import-actions"><button class="small" id="apply-ocr">Apply recognized fields</button><span>Project, boring, dates, water, depth, and descriptions are detected when present.</span></div>` : ""}
    <div class="guidance"><strong>KYTC data checklist</strong><ul><li>Record actual total hole depth before interval data.</li><li>Use consecutive lithology intervals.</li><li>Record both top and bottom depth for non-consecutive samples.</li><li>For SPT samples, retain each six-inch blow count.</li><li>Record dated groundwater observations or mark the hole dry.</li></ul></div>`;
}

function sampleInput(i: number, prop: keyof Sample, label: string, type = "text") {
  return `<label><span>${label}</span><input data-s="${i}" data-prop="${prop}" type="${type}" step=".1" value="${esc(state.samples[i][prop])}"></label>`;
}

function renderBoringReport() {
  const depth = Math.max(5, state.holeDepth);
  const bodyTop = 224, bodyHeight = 710;
  const y = (d: number) => bodyTop + Math.min(d, depth) / depth * bodyHeight;
  const ticks = Array.from({ length: Math.floor(depth) + 1 }, (_, i) => i);
  return `<article class="report-page boring-page">
    <div class="report-border"></div>
    <header class="report-header">
      <div class="report-logo"><span>KY</span><small>GEOTECH</small></div>
      <div class="head-left">${meta("Boring:", state.boring)}${meta("Project:", `${state.project}<br>${state.subtitle}`)}${meta("Location:", state.location)}${meta("Surface Elevation:", state.elevation)}${meta("Depth to Water:", state.water)}${meta("Date Completed:", state.completed)}</div>
      <div class="head-right">${meta("File:", state.file)}${meta("Project Engineer:", state.projectEngineer)}${meta("Field Engineer:", state.fieldEngineer)}${meta("Drafted by:", state.draftedBy)}${meta("Date of Drawing:", state.drawingDate)}</div>
    </header>
    <div class="boring-grid report-body">
      <div class="col-head lab-head">LAB<br>TEST<br>RESULTS</div><div class="col-head vertical">MOIST.<br>CONT. %</div><div class="col-head vertical">DRY<br>DEN. PCF</div><div class="col-head blows-head">BLOWS<br>PER<br>FT.<small>6-in. increments</small></div><div class="col-head vertical sample-head">SAMPLE</div><div class="col-head vertical depth-head">DEPTH</div><div class="col-head class-head">CLASSIFICATION</div>
      <div class="body-cell lab-col">${state.samples.filter(s => s.lab).map(s => `<div class="at" style="top:${y(s.top)-bodyTop}px">${esc(s.lab).replace(/\n/g,"<br>")}</div>`).join("")}</div>
      <div class="body-cell moisture-col">${sampleValues("moisture", y, bodyTop)}</div>
      <div class="body-cell density-col">${sampleValues("density", y, bodyTop)}</div>
      <div class="body-cell blows-col">${state.samples.map(s => `<div class="sample-value" style="top:${y((s.top+s.bottom)/2)-bodyTop}px">${esc(s.blows)}${s.nValue ? `<small>(${esc(s.nValue)})</small>` : ""}</div>`).join("")}</div>
      <div class="body-cell sample-col">${state.samples.map(s => `<div class="sample-bar" style="top:${y(s.top)-bodyTop}px;height:${Math.max(5,y(s.bottom)-y(s.top))}px"></div><span style="top:${y((s.top+s.bottom)/2)-bodyTop}px">${esc(s.number)}</span>`).join("")}</div>
      <div class="body-cell depth-col">${ticks.map(t => `<i class="${t % 5 === 0 ? "major" : ""}" style="top:${y(t)-bodyTop}px"></i>${t > 0 && t % 5 === 0 ? `<b style="top:${y(t)-bodyTop-7}px">${t}</b>` : ""}`).join("")}</div>
      <div class="body-cell class-col">${state.layers.map(l => `<div class="layer" style="top:${y(l.top)-bodyTop}px;height:${Math.max(2,y(l.bottom)-y(l.top))}px"><div class="pattern ${esc(l.pattern)}"></div><p>${esc(l.description)}<strong>${esc(l.group)}</strong></p></div>`).join("")}<div class="boh" style="top:${y(depth)-bodyTop-22}px">BOH @ ${depth.toFixed(1)}'</div></div>
    </div>
    <footer class="figure">Figure&nbsp;&nbsp; ${esc(state.figure)}</footer>
  </article>`;
}

function sampleValues(prop: "moisture" | "density", y: (d:number)=>number, top: number) {
  return state.samples.map(s => s[prop] ? `<div class="sample-value" style="top:${y((s.top+s.bottom)/2)-top}px">${esc(s[prop])}</div>` : "").join("");
}

function meta(label: string, value: string) {
  const safeValue = value.split("<br>").map(esc).join("<br>");
  return `<div class="meta"><b>${esc(label)}</b><span>${safeValue}</span></div>`;
}

function renderSieveReport() {
  const x0 = 96, y0 = 118, w = 544, h = 400;
  const x = (size: number) => x0 + (2 - Math.log10(Math.max(.001, Math.min(100, size)))) / 5 * w;
  const y = (passing: number) => y0 + (100 - Math.max(0, Math.min(100, passing))) / 100 * h;
  const points = [...state.sieve].sort((a,b) => b.size-a.size);
  const path = points.map((p,i) => `${i ? "L" : "M"} ${x(p.size).toFixed(1)} ${y(p.passing).toFixed(1)}`).join(" ");
  const verticals = Array.from({length: 51},(_,i) => 10 ** (2-i/10));
  const horizontals = Array.from({length: 21},(_,i) => i*5);
  const boundaries = [75, 19, 4.75, 2, .425, .075];
  return `<article class="report-page sieve-page">
    <div class="report-border"></div>
    <div class="analysis-label"><span>Sieve Analysis</span><span>Hydrometer Analysis</span></div>
    <svg class="chart" viewBox="0 0 736 590" aria-label="Grain size distribution chart">
      ${verticals.map(v => `<line x1="${x(v)}" y1="${y0}" x2="${x(v)}" y2="${y0+h}" class="${Math.abs(Math.log10(v)%1)<.001 ? "grid major" : "grid"}"/>`).join("")}
      ${horizontals.map(v => `<line x1="${x0}" y1="${y(v)}" x2="${x0+w}" y2="${y(v)}" class="${v%10===0 ? "grid major" : "grid"}"/>`).join("")}
      <rect x="${x0}" y="${y0}" width="${w}" height="${h}" class="plot-border"/>
      ${[100,10,1,.1,.01,.001].map(v => `<text x="${x(v)}" y="${y0+h+18}" text-anchor="middle">${v}</text>`).join("")}
      ${Array.from({length:11},(_,i)=>i*10).map(v => `<text x="${x0-8}" y="${y(v)+4}" text-anchor="end">${v}</text>`).join("")}
      <text x="${x0+w/2}" y="${y0+h+42}" text-anchor="middle" class="axis-title">PARTICLE SIZE (mm)</text>
      <text transform="translate(54 ${y0+h/2}) rotate(-90)" text-anchor="middle" class="axis-title">PERCENT FINER BY WEIGHT</text>
      <path d="${path}" class="curve"/>
      ${points.map(p => `<circle cx="${x(p.size)}" cy="${y(p.passing)}" r="3.2"/>`).join("")}
      ${boundaries.map(v => `<line x1="${x(v)}" y1="548" x2="${x(v)}" y2="582" class="class-line"/>`).join("")}
    </svg>
    <div class="size-labels"><span>3"</span><span>3/4"</span><span>#4</span><span>#10</span><span>#40</span><span>#200</span></div>
    <div class="class-band"><span>Gravel<small>coarse&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; fine</small></span><span>Sand<small>coarse&nbsp;&nbsp;&nbsp; medium&nbsp;&nbsp;&nbsp; fine</small></span><span>Silt and Clay</span></div>
    <table class="results"><thead><tr><th>Sample ID</th><th>Depth</th><th>Classification</th><th>MC%</th><th>LL</th><th>PL</th><th>PI</th></tr></thead><tbody><tr><td>${esc(state.sampleId)}</td><td>${state.sampleDepth}</td><td>${esc(state.classification)}</td><td>${esc(state.mc)}</td><td>${esc(state.ll)}</td><td>${esc(state.pl)}</td><td>${esc(state.pi)}</td></tr></tbody></table>
    <table class="results gradation"><thead><tr><th>Sample ID</th><th>Depth</th><th>% Gravel</th><th>% Sand</th><th>% Silt & Clay</th></tr></thead><tbody><tr><td>${esc(state.sampleId)}</td><td>${state.sampleDepth}</td><td>${state.gravel}</td><td>${state.sand}</td><td>${state.fines}</td></tr></tbody></table>
    <footer class="sieve-footer"><div class="report-logo"><span>KY</span><small>GEOTECH</small></div><div><h2>GRAIN SIZE DISTRIBUTION</h2><p>${esc(state.project)}<br>${esc(state.subtitle)}<br>${esc(state.location)}</p></div><div><span>File: ${esc(state.file)}</span><span>${esc(state.drawingDate)}</span></div></footer>
    <div class="figure">Figure&nbsp;&nbsp; ${esc(state.figure)}</div>
  </article>`;
}

function bindEvents() {
  document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach(el => el.onclick = () => { activeTab = el.dataset.tab as typeof activeTab; render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-report]").forEach(el => el.onclick = () => {
    state.report = el.dataset.report as State["report"];
    activeTab = state.report === "boring" ? "project" : "sieve";
    render();
  });
  document.querySelectorAll<HTMLInputElement>("[data-key]").forEach(el => el.oninput = () => {
    const key = el.dataset.key as keyof State;
    (state as unknown as Record<string, unknown>)[key] = el.type === "number" ? num(el.value) : el.value;
    refreshPreview();
  });
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("[data-l]").forEach(el => el.oninput = () => {
    const i = Number(el.dataset.l); const prop = el.dataset.prop as keyof Layer;
    (state.layers[i] as unknown as Record<string, unknown>)[prop] = el instanceof HTMLInputElement && el.type === "number" ? num(el.value) : el.value;
    refreshPreview();
  });
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-s]").forEach(el => el.oninput = () => {
    const i = Number(el.dataset.s); const prop = el.dataset.prop as keyof Sample;
    (state.samples[i] as unknown as Record<string, unknown>)[prop] = el.type === "number" ? num(el.value) : el.value;
    refreshPreview();
  });
  document.querySelectorAll<HTMLInputElement>("[data-v]").forEach(el => el.oninput = () => {
    const i = Number(el.dataset.v); const prop = el.dataset.prop as keyof SievePoint;
    state.sieve[i][prop] = num(el.value);
    refreshPreview();
  });
  document.querySelector("#add-layer")?.addEventListener("click", () => { const top = state.layers.at(-1)?.bottom ?? 0; state.layers.push({top,bottom:top+5,description:"New soil interval",group:"",pattern:"clay"}); render(); });
  document.querySelector("#add-sample")?.addEventListener("click", () => { const top = state.samples.at(-1)?.bottom ?? 0; state.samples.push({number:String(state.samples.length+1),top,bottom:top+1.5,blows:"",nValue:"",moisture:"",density:"",lab:""}); render(); });
  document.querySelector("#add-sieve")?.addEventListener("click", () => { state.sieve.push({size:.075,passing:0}); render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-remove-layer]").forEach(el => el.onclick = () => { state.layers.splice(Number(el.dataset.removeLayer),1); render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-remove-sample]").forEach(el => el.onclick = () => { state.samples.splice(Number(el.dataset.removeSample),1); render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-remove-sieve]").forEach(el => el.onclick = () => { state.sieve.splice(Number(el.dataset.removeSieve),1); render(); });
  document.querySelector("#excel")?.addEventListener("click", exportExcel);
  document.querySelector("#print")?.addEventListener("click", () => window.print());
  document.querySelector("#load-demo")?.addEventListener("click", () => { state = structuredClone(defaults); activeTab = "project"; ocrText = ""; render(); });
  document.querySelector<HTMLInputElement>("#image-upload")?.addEventListener("change", async e => {
    const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return;
    ocrProgress = "Starting text recognition…"; render();
    try {
      const worker = await createWorker("eng", 1, { logger: m => { if (m.status === "recognizing text") { ocrProgress = `Recognizing text · ${Math.round((m.progress ?? 0)*100)}%`; render(); } } });
      const result = await worker.recognize(file);
      await worker.terminate();
      ocrText = result.data.text; ocrProgress = "Recognition complete"; render();
    } catch (error) {
      ocrProgress = `Could not recognize this image: ${error instanceof Error ? error.message : "unknown error"}`; render();
    }
  });
  document.querySelector("#apply-ocr")?.addEventListener("click", () => { parseOcr((document.querySelector<HTMLTextAreaElement>("#ocr-text")?.value ?? ocrText)); activeTab = "project"; render(); });
}

function refreshPreview() {
  const wrap = document.querySelector(".paper-wrap");
  if (wrap) wrap.innerHTML = state.report === "boring" ? renderBoringReport() : renderSieveReport();
}

function parseOcr(text: string) {
  const one = (pattern: RegExp) => text.match(pattern)?.[1]?.trim();
  state.project = one(/Project\s*:\s*([^\n]+)/i) ?? state.project;
  state.location = one(/Location\s*:\s*([^\n]+)/i) ?? state.location;
  state.file = one(/File\s*:\s*([^\n]+)/i) ?? state.file;
  state.boring = one(/Boring\s*:\s*([^\n]+)/i) ?? state.boring;
  state.elevation = one(/Surface\s+Elevation\s*:\s*([^\n]+)/i) ?? state.elevation;
  state.water = one(/Depth\s+to\s+Water\s*:\s*([^\n]+)/i) ?? state.water;
  state.completed = one(/Date\s+Completed\s*:\s*([^\n]+)/i) ?? state.completed;
  state.projectEngineer = one(/Project\s+Engineer\s*:\s*([^\n]+)/i) ?? state.projectEngineer;
  state.fieldEngineer = one(/Field\s+Engineer\s*:\s*([^\n]+)/i) ?? state.fieldEngineer;
  state.draftedBy = one(/Drafted\s+by\s*:\s*([^\n]+)/i) ?? state.draftedBy;
  const depth = one(/(?:BOH|Bottom\s+of\s+Hole)\s*(?:@|at)?\s*(\d+(?:\.\d+)?)/i);
  if (depth) state.holeDepth = num(depth, state.holeDepth);
  const descriptions = text.split(/\n/).map(s => s.trim()).filter(s => /\b(?:SILT|SAND|CLAY|GRAVEL|SHALE|LIMESTONE|BASALT|BEDROCK|PAVEMENT)\b/.test(s) && s.length > 12);
  if (descriptions.length) {
    const interval = state.holeDepth / descriptions.length;
    state.layers = descriptions.slice(0, 8).map((description, i, all) => ({
      top: +(i * interval).toFixed(1), bottom: +(i === all.length-1 ? state.holeDepth : (i+1)*interval).toFixed(1),
      description, group: "", pattern: /SAND/i.test(description) ? "sand" : /GRAVEL/i.test(description) ? "gravel" : /ROCK|SHALE|LIMESTONE|BASALT/i.test(description) ? "rock" : /PAVEMENT/i.test(description) ? "pavement" : "clay"
    }));
  }
}

type ExcelCell = string | number;

async function exportExcel() {
  const button = document.querySelector<HTMLButtonElement>("#excel");
  const report = document.querySelector<HTMLElement>(".report-page");
  if (!report || !button) {
    window.alert("The report preview is not available to export.");
    return;
  }
  button.disabled = true;
  button.textContent = "Exporting…";
  try {
    const imageUrl = await toPng(report, { backgroundColor: "#fff", pixelRatio: 2 });
    const image = new Uint8Array(await (await fetch(imageUrl)).arrayBuffer());
    downloadExcelWorkbook(image);
  } catch (error) {
    window.alert(`Could not export the Excel report: ${error instanceof Error ? error.message : "unknown error"}`);
  } finally {
    button.disabled = false;
    button.textContent = "Export Excel";
  }
}

function downloadExcelWorkbook(reportImage: Uint8Array) {
  const project: ExcelCell[][] = [
    ["Field", "Value"],
    ["Report type", state.report === "boring" ? "Boring log" : "Grain-size report"],
    ["Project", state.project],
    ["Subtitle", state.subtitle],
    ["Location", state.location],
    ["File number", state.file],
    ["Boring number", state.boring],
    ["Surface elevation", state.elevation],
    ["Depth to water", state.water],
    ["Date completed", state.completed],
    ["Date of drawing", state.drawingDate],
    ["Project engineer", state.projectEngineer],
    ["Field engineer", state.fieldEngineer],
    ["Drafted by", state.draftedBy],
    ["Total hole depth (ft)", state.holeDepth],
    ["Figure", state.figure]
  ];
  const lithology: ExcelCell[][] = [
    ["Top (ft)", "Bottom (ft)", "Description", "Geologic group / origin", "Pattern"],
    ...state.layers.map(layer => [layer.top, layer.bottom, layer.description, layer.group, layer.pattern])
  ];
  const samples: ExcelCell[][] = [
    ["Sample", "Top (ft)", "Bottom (ft)", "6-in. blows", "N-value", "Moisture (%)", "Dry density (pcf)", "Lab results"],
    ...state.samples.map(sample => [
      sample.number, sample.top, sample.bottom, sample.blows, sample.nValue,
      sample.moisture, sample.density, sample.lab
    ])
  ];
  const sieve: ExcelCell[][] = [
    ["Sample summary", "Value"],
    ["Sample ID", state.sampleId],
    ["Depth (ft)", state.sampleDepth],
    ["Classification", state.classification],
    ["Moisture (%)", state.mc],
    ["Liquid limit", state.ll],
    ["Plastic limit", state.pl],
    ["Plasticity index", state.pi],
    ["Gravel (%)", state.gravel],
    ["Sand (%)", state.sand],
    ["Silt & clay (%)", state.fines],
    [],
    ["Opening (mm)", "Percent passing"],
    ...state.sieve.map(point => [point.size, point.passing])
  ];
  const sheets = [
    { name: "Project", rows: project, widths: [24, 48], headerRows: [0] },
    { name: "Lithology", rows: lithology, widths: [12, 12, 48, 28, 16], headerRows: [0] },
    { name: "Samples", rows: samples, widths: [12, 12, 12, 16, 12, 16, 20, 42], headerRows: [0] },
    { name: "Sieve Data", rows: sieve, widths: [24, 48], headerRows: [0, 12] }
  ];
  const sheetNames = ["Report Layout", ...sheets.map(sheet => sheet.name)];
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": xmlFile(contentTypesXml(sheetNames.length)),
    "_rels/.rels": xmlFile(rootRelationshipsXml()),
    "xl/workbook.xml": xmlFile(workbookXml(sheetNames)),
    "xl/_rels/workbook.xml.rels": xmlFile(workbookRelationshipsXml(sheetNames.length)),
    "xl/styles.xml": xmlFile(stylesXml()),
    "xl/worksheets/sheet1.xml": xmlFile(layoutWorksheetXml()),
    "xl/worksheets/_rels/sheet1.xml.rels": xmlFile(layoutWorksheetRelationshipsXml()),
    "xl/drawings/drawing1.xml": xmlFile(reportDrawingXml()),
    "xl/drawings/_rels/drawing1.xml.rels": xmlFile(reportDrawingRelationshipsXml()),
    "xl/media/report.png": reportImage
  };
  sheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 2}.xml`] = xmlFile(worksheetXml(sheet.rows, sheet.widths, sheet.headerRows));
  });
  const blob = new Blob([zipSync(files, { level: 6 })], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${safeFilename(state.file || state.project || "boring-report")}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

const xmlFile = (xml: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`);
const xml = (value: unknown) => String(value ?? "")
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
  .replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
const safeFilename = (value: string) => value.trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/[.\s]+$/g, "") || "boring-report";

function columnName(index: number) {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

function worksheetXml(rows: ExcelCell[][], widths: number[], headerRows: number[]) {
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const reference = `${columnName(columnIndex)}${rowIndex + 1}`;
      const style = headerRows.includes(rowIndex) ? ` s="1"` : "";
      return typeof value === "number"
        ? `<c r="${reference}"${style}><v>${value}</v></c>`
        : `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  const columns = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${columns}</cols><sheetData>${sheetRows}</sheetData></worksheet>`;
}

function workbookXml(names: string[]) {
  const sheets = names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
  return `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
}

function workbookRelationshipsXml(sheetCount: number) {
  const sheets = Array.from({ length: sheetCount }, (_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
  ).join("");
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets}<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
}

function contentTypesXml(sheetCount: number) {
  const sheets = Array.from({ length: sheetCount }, (_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
  ).join("");
  return `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>${sheets}</Types>`;
}

function rootRelationshipsXml() {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
}

function stylesXml() {
  return `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6E1"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

function layoutWorksheetXml() {
  const columns = Array.from({ length: 12 }, (_, index) => `<col min="${index + 1}" max="${index + 1}" width="9" customWidth="1"/>`).join("");
  const rows = Array.from({ length: 71 }, (_, index) => `<row r="${index + 1}" ht="15" customHeight="1"/>`).join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><cols>${columns}</cols><sheetData>${rows}</sheetData><pageMargins left="0" right="0" top="0" bottom="0" header="0" footer="0"/><pageSetup paperSize="1" orientation="portrait" fitToWidth="1" fitToHeight="1"/><drawing r:id="rId1"/></worksheet>`;
}

function layoutWorksheetRelationshipsXml() {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`;
}

function reportDrawingXml() {
  const width = 816 * 9525;
  const height = 1056 * 9525;
  return `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${width}" cy="${height}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Report preview"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}

function reportDrawingRelationshipsXml() {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/report.png"/></Relationships>`;
}

render();
