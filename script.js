// PolitikSim – script.js (Oberfläche, verbunden mit Supabase)
import * as api from "./supabase.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, TICK_FUNCTION } from "./config.js";
import { renderParliament } from "./parliament.js";

const DAY = 864e5;
const GROUP = { home: "start", news: "start", party: "party", settings: "party", parl: "politics", laws: "politics", coal: "politics", deb: "politics", chat: "politics", budget: "politics", campaign: "politics", stats: "stats", more: "more" };
const BACK = { news: "home", settings: "more" };
const SEG = [["parl", "Bundestag"], ["laws", "Gesetze"], ["budget", "Haushalt"], ["campaign", "Wahlkampf"], ["coal", "Koalition"], ["deb", "Debatten"], ["chat", "Chat"]];
const TABBAR = [["start", "Start"], ["party", "Partei"], ["politics", "Politik"], ["stats", "Statistiken"], ["more", "Mehr"]];
const PATHS = {
  start: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
  party: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 19a6 6 0 0 1 12 0M15 15a4.5 4.5 0 0 1 6 4"/>',
  politics: '<path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>',
  stats: '<path d="M5 20v-7M12 20V4M19 20v-10"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
  user: '<circle cx="12" cy="9" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  play: '<path d="M8 5v14l11-7z" style="fill:currentColor"/>',
  plus: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
  news: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
};
const ICON = Object.fromEntries(Object.entries(PATHS).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));
const DOME = '<svg class="dome" viewBox="0 0 220 130" aria-hidden="true"><g fill="none" stroke="#a9c1f0" stroke-width="2.5" stroke-linecap="round"><path d="M30 120V78h160v42M60 78a50 50 0 0 1 100 0M110 28V12M110 12l16 5-16 5"/><path d="M52 78v42M78 78v42M104 78v42M130 78v42M156 78v42M12 120h196"/></g></svg>';
let openCount = 0, lastPol = "parl";
const CHANNELS = [["global", "Globalchat"], ["party", "Parteichat"], ["coalition", "Koalitionschat"], ["bundestag", "Bundestagschat"]];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dist = (a, b) => api.DIMS.reduce((s, d) => s + Math.abs(Number(a[d]) - Number(b[d])), 0) / api.DIMS.length;
const stats = (p) => (Array.isArray(p?.party_stats) ? p.party_stats[0] : p?.party_stats) ?? {};

let user = null, G = null, tab = "home", chan = "global", chatRows = [], mode = "login";
let T = { step: "party", i: 0, ans: [], f: {}, file: null };
let coalBase = 0, unsubChat = null, unsubTables = [], renderToken = 0;

const say = (m) => { const e = $("#err"); if (e) e.textContent = m; else alert(m); };
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { say(e.message || String(e)); } };

/* ---------- Start ---------- */
async function boot() {
  const app = $("#app");
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    app.innerHTML = '<div class="center card"><h2>Supabase ist noch nicht verbunden</h2><p class="mu">Trage in <b>config.js</b> die Project URL und den anon key aus Supabase (Project Settings, API) ein und lade die Seite neu.</p></div>';
    return;
  }
  api.initSupabase(SUPABASE_URL, SUPABASE_ANON_KEY);
  api.setFunctionName(TICK_FUNCTION);
  user = await api.currentUser();
  if (!user) return renderAuth();
  await refresh();
}

async function refresh() {
  G = await api.loadGame();
  if (!G.myParty) return renderParty();
  subscribe();
  await render();
}

function subscribe() {
  if (unsubChat) return;
  unsubChat = api.subscribeChat((m) => {
    if (m.channel === chan && tab === "chat") { chatRows.push(m); drawChat(); }
  });
  ["laws", "election_results", "coalitions", "coalition_invites"].forEach((t) => unsubTables.push(api.subscribeTable(t, () => { if (["parl", "laws", "coal"].includes(tab)) render(); })));
}

/* ---------- Login, Partei, Politiktest ---------- */
function renderAuth() {
  const su = mode === "signup";
  $("#app").innerHTML = `<div class="center"><h1>PolitikSim</h1><p class="mu">Gründe eine Partei, gewinne Wahlen und werde Kanzler.</p><div class="card">
  ${su ? '<label for="un">Benutzername</label><input id="un" autocomplete="username" maxlength="30">' : ""}
  <label for="em">E-Mail</label><input id="em" type="email" autocomplete="email">
  <label for="pw">Passwort (mindestens 8 Zeichen)</label><input id="pw" type="password" autocomplete="${su ? "new-password" : "current-password"}">
  <p id="err" class="err sm"></p>
  <button class="b" id="go">${su ? "Konto erstellen" : "Einloggen"}</button>
  <button class="b g" id="sw" style="margin-left:8px">${su ? "Ich habe schon ein Konto" : "Neues Konto"}</button></div></div>`;
  $("#sw").onclick = () => { mode = su ? "login" : "signup"; renderAuth(); };
  $("#go").onclick = guard(async () => {
    const email = $("#em").value.trim(), pw = $("#pw").value;
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Bitte eine gültige E-Mail-Adresse eingeben.");
    if (pw.length < 8) throw new Error("Das Passwort braucht mindestens 8 Zeichen.");
    if (su) {
      const name = $("#un").value.trim();
      if (name.length < 2) throw new Error("Bitte einen Benutzernamen mit mindestens 2 Zeichen eingeben.");
      await api.signUp(email, pw, name);
    }
    await api.signIn(email, pw);
    await boot();
  });
}

function renderParty() {
  const app = $("#app");
  if (T.step === "party") {
    app.innerHTML = `<div class="center"><h1>Partei gründen</h1><div class="card">
    <label for="pn">Parteiname</label><input id="pn" maxlength="40" value="${esc(T.f.name || "")}">
    <label for="pc">Parteifarbe</label><input id="pc" type="color" value="${T.f.color || "#2962FF"}">
    <label for="lf">Parteilogo (optional, bis 150 KB)</label><input id="lf" type="file" accept="image/*">
    <p id="err" class="err sm"></p><button class="b" id="nx">Weiter zum Politiktest</button></div></div>`;
    $("#nx").onclick = guard(async () => {
      const name = $("#pn").value.trim(), file = $("#lf").files[0] || null;
      if (name.length < 2) throw new Error("Bitte einen Parteinamen mit mindestens 2 Zeichen eingeben.");
      if (file && file.size > 150000) throw new Error("Das Logo darf höchstens 150 KB groß sein.");
      T = { step: "test", i: 0, ans: [], f: { name, color: $("#pc").value }, file };
      renderParty();
    });
    return;
  }
  const q = api.QUESTIONS[T.i];
  app.innerHTML = `<div class="center"><p class="mu">Politiktest · Frage ${T.i + 1} von ${api.QUESTIONS.length}</p>
  <div class="bar" style="margin-bottom:18px"><i style="width:${(T.i / api.QUESTIONS.length) * 100}%;background:#2962FF"></i></div>
  <div class="card"><h2>${esc(q[0])}</h2>${api.ANSWERS.map((a, k) => `<button class="opt" data-k="${k}">${a[0]}</button>`).join("")}<p id="err" class="err sm"></p></div></div>`;
  app.querySelectorAll(".opt").forEach((b) => b.onclick = guard(async () => {
    T.ans.push(api.ANSWERS[Number(b.dataset.k)][1]); T.i++;
    if (T.i < api.QUESTIONS.length) return renderParty();
    await api.createParty({ name: T.f.name, color: T.f.color, logoFile: T.file, answers: T.ans });
    T = { step: "party", i: 0, ans: [], f: {}, file: null };
    await refresh();
  }));
}

/* ---------- Gerüst ---------- */
async function render() {
  const token = ++renderToken, mp = G.myParty, grp = GROUP[tab] || "start";
  if (grp === "politics") lastPol = tab;
  const day = G.game.current_day, leg = Math.floor((day - 1) / 10) + 1;
  const date = new Date(2030, 0, day).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
  let body;
  try { body = await views[tab](); } catch (e) { body = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
  if (token !== renderToken) return;
  const head = `<header class="appbar"><div><div class="brand">POLITIKSIM<i class="stripe"></i></div><div class="sm mu">${date} · Legislaturperiode ${leg}</div></div><span class="sp"></span>
  <button class="ib" data-go="news" aria-label="Nachrichten">${ICON.bell}${openCount > 0 ? `<span class="badge">${openCount}</span>` : ""}</button>
  <button class="ib" data-go="more" aria-label="Mehr">${ICON.user}</button></header>`;
  const sub = grp === "politics" ? `<div class="seg">${SEG.map(([k, n]) => `<button data-go="${k}" class="${k === tab ? "on" : ""}">${n}</button>`).join("")}</div>`
    : BACK[tab] ? `<button class="back" data-go="${BACK[tab]}">‹ Zurück</button>` : "";
  const bar = `<nav class="tabbar"><div>${TABBAR.map(([k, n]) => `<button data-g="${k}" class="${k === grp ? "on" : ""}">${ICON[k]}<span>${n}</span></button>`).join("")}</div></nav>`;
  $("#app").innerHTML = head + sub + body + bar;
  document.querySelectorAll("[data-go]").forEach((el) => el.onclick = () => { tab = el.dataset.go; render(); window.scrollTo(0, 0); });
  document.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => { const k = b.dataset.g; tab = k === "start" ? "home" : k === "politics" ? lastPol : k; render(); window.scrollTo(0, 0); });
  after[tab]?.();
}
const rcard = (go, icon, title, sub, extra = "", iconStyle = "") => `<button class="rc" data-go="${go}"><span class="ic" style="${iconStyle}">${icon}</span><span><b>${title}</b><span class="sm mu">${sub}</span></span>${extra}<span class="ch">${ICON.chev}</span></button>`;
const badge = (n) => (n > 0 ? `<span class="badge">${n} offen</span>` : "");
const mark = (p) => (p.logo_url ? `<img class="logo" src="${esc(p.logo_url)}" alt="" style="width:44px;height:44px">` : esc(p.name[0].toUpperCase()));
function voteHtml(l) {
  if (l.status !== "Abstimmung") return "";
  if (!(G.myParty.seats > 0)) return '<p class="sm mu">Deine Fraktion hat keine Sitze und kann nicht abstimmen.</p>';
  const mine = (l.law_votes || []).find((v) => v.party_id === G.myParty.id)?.vote;
  const b = (v, txt) => `<button class="opt${mine === v ? " sel" : ""}" style="display:inline-block;width:auto;margin-right:8px" data-vl="${l.id}" data-v="${v}">${txt}</button>`;
  return `<div style="margin-top:8px">${b("ja", "Ja")}${b("nein", "Nein")}${b("enthaltung", "Enthaltung")}<p class="sm mu">${mine ? "Deine Fraktion hat abgestimmt. Du kannst die Stimme bis zur Auszählung ändern." : `Stimmst du nicht ab, zählt deine Fraktion bei der Auszählung nach ihrem Profil. Deine Stimme hat ${G.myParty.seats} Sitze.`}</p></div>`;
}
function bindVotes() {
  document.querySelectorAll("[data-vl]").forEach((b) => b.onclick = guard(async () => { await api.castVote(b.dataset.vl, b.dataset.v); render(); }));
}
const isChancellor = () => !!G.coalition && G.coalition.chancellor_party_id === G.myParty.id;
const pName = (id) => G.parties.find((p) => p.id === id)?.name ?? "Unbekannt";
const pCol = (id) => G.parties.find((p) => p.id === id)?.color ?? "#888";
const bars = (rows) => rows.map((r) => `<div class="row"><span class="n"><i class="dot" style="background:${pCol(r.party_id)}"></i> ${esc(pName(r.party_id))}</span><div class="bar"><i style="width:${Math.min(100, Number(r.share) * 220).toFixed(1)}%;background:${pCol(r.party_id)}"></i></div><span class="v">${(Number(r.share) * 100).toFixed(1)} %${r.seats !== undefined ? " · " + r.seats : ""}</span></div>`).join("");

/* ---------- Ansichten ---------- */
const views = {
  async campaign() {
    const g = G.game, mp = G.myParty, acts = await api.loadCampaignToday(g.current_day);
    const s = stats(mp), funds = Number(s.funds ?? 100), left = Math.max(0, 3 - acts.length), ap = s.approval || {};
    const phase = (g.current_day - 1) % 10 >= 7, next = 10 - ((g.current_day - 1) % 10);
    const A = [["plakate", "Plakatkampagne", "Alle Wählergruppen +3 %", 10, false], ["kundgebung", "Großkundgebung", "Alle Wählergruppen +5 %", 25, false], ["talkshow", "Talkshow-Auftritt", "Eine Gruppe +7 %", 15, true], ["social", "Social-Media-Kampagne", "Eine Gruppe +6 %", 12, true], ["haustuer", "Haustürwahlkampf", "Eine Gruppe +4 %", 6, true]];
    const opts = G.groups.map((x) => `<option value="${x.id}">${esc(x.name)} (${(Number(ap[String(x.id)] ?? 0.5) * 100).toFixed(0)} %)</option>`).join("");
    return `<div class="card"><h2>Wahlkampf</h2><div class="st"><div><b>${funds.toFixed(0)} Mio. €</b>Parteikasse</div><div><b>${left}/3</b>Aktionen heute</div><div><b>${next}</b>Tage bis zur Wahl</div></div>
    <p class="sm mu" style="margin-top:12px">${phase ? "Wahlkampfphase: Alle Aktionen wirken 1,5-fach. " : "In den letzten 3 Tagen vor der Wahl wirken Aktionen 1,5-fach. "}Jeden Spieltag kommen 10 Mio. € plus 0,05 Mio. € je Sitz in die Kasse. Die Zufriedenheit fällt täglich etwas zur Mitte zurück, deshalb lohnt sich Wahlkampf regelmäßig. Auch die KI-Parteien führen Wahlkampf.</p>
    <label for="cg">Zielgruppe für gezielte Aktionen</label><select id="cg">${opts}</select><p id="err" class="err sm"></p></div>
    ${A.map(([k, n, d, c, one]) => `<button class="rc" data-ca="${k}" data-one="${one ? 1 : 0}" ${left === 0 || funds < c ? "disabled" : ""}><span class="ic">${ICON.plus}</span><span><b>${n}</b><span class="sm mu">${d} · ${c} Mio. €</span></span></button>`).join("")}`;
  },
  async budget() {
    const { budget: b, history } = await api.loadBudget();
    if (!b) return '<div class="card"><p class="err">Der Staatshaushalt ist noch nicht eingerichtet. Führe database_v3.sql im SQL Editor aus.</p></div>';
    const NAMES = { soziales: "Soziales und Rente", gesundheit: "Gesundheit", bildung: "Bildung", verteidigung: "Verteidigung", infrastruktur: "Infrastruktur", klima: "Klima und Umwelt", verwaltung: "Verwaltung" };
    const items = b.items, keys = Object.keys(NAMES).filter((k) => k in items);
    const gdp = Number(b.gdp), ratio = Number(b.debt) / gdp, saldo = Number(b.revenue) - Number(b.spend), mx = Math.max(...keys.map((k) => Number(items[k])));
    const laws = await api.loadLaws();
    const open = laws.find((l) => l.kind === "haushalt" && ["Entwurf", "Debatte", "Abstimmung"].includes(l.status));
    const f = (x, d = 0) => Number(x).toLocaleString("de-DE", { maximumFractionDigits: d });
    const bars = keys.map((k) => `<div class="row"><span class="n" style="width:130px">${NAMES[k]}</span><div class="bar"><i style="width:${(Number(items[k]) / mx) * 100}%;background:#2962FF"></i></div><span class="v">${f(items[k])} Mrd.</span></div>`).join("");
    const hist = history.map((h) => `<div class="row"><span class="n" style="width:60px">Tag ${h.day_number}</span><span class="sm">Saldo ${f(Number(h.revenue) - Number(h.spend))} Mrd. · Schulden ${f((Number(h.debt) / Number(h.gdp)) * 100)} % BIP · Wachstum ${f(Number(h.growth) * 100, 1)} %</span></div>`).join("");
    const form = isChancellor()
      ? (open ? `<div class="card"><h3>Haushaltsentwurf läuft</h3><p class="sm mu">${esc(open.title)}: ${open.status}. Beraten und abgestimmt wird wie bei jedem Gesetz.</p></div>`
        : `<div class="card"><h2>Haushaltsentwurf einbringen</h2><label for="bt">Steuerquote in % des BIP (15 bis 40)</label><input id="bt" type="number" step="0.5" min="15" max="40" value="${b.tax_rate}">${keys.map((k) => `<label for="bi-${k}">${NAMES[k]} in Mrd. € (höchstens ±50 %)</label><input class="bi" data-k="${k}" id="bi-${k}" type="number" step="1" min="1" value="${Math.round(items[k])}">`).join("")}<p id="err" class="err sm"></p><button class="b" id="bp">Entwurf einbringen</button></div>`)
      : '<div class="card"><p class="sm mu">Nur der Kanzler bringt einen Haushaltsentwurf ein. Er wird wie ein Gesetz beraten und im Bundestag abgestimmt.</p></div>';
    return `<div class="card"><h2>Staatshaushalt</h2><div class="st"><div><b>${f(gdp)} Mrd. €</b>Wirtschaftsleistung</div><div><b>${f(b.tax_rate, 1)} %</b>Steuerquote</div><div><b>${f(saldo)} Mrd. €</b>Saldo letzter Abschluss</div><div><b>${f(ratio * 100)} %</b>Schuldenquote</div><div><b>${f(Number(b.growth) * 100, 1)} %</b>Wachstum</div></div>
    <p class="sm mu" style="margin-top:12px">Jeder Spieltag ist ein Haushaltsjahr. Die Regierung wird für Wachstum und ausgeglichene Haushalte belohnt, die Opposition profitiert von schlechten Zahlen. Schulden über 85 % der Wirtschaftsleistung lösen Schuldenkrisen aus.</p></div>
    <div class="card"><h3>Ausgaben</h3>${bars}</div>${form}<div class="card"><h3>Entwicklung</h3>${hist || '<p class="mu sm">Noch keine Abschlüsse.</p>'}</div>`;
  },
  async home() {
    const g = G.game, mp = G.myParty;
    const evs = await api.loadTodayEvents(g.current_day);
    const [dec, laws, polls, acts] = await Promise.all([api.loadMyDecisions(evs.map((e) => e.id)), api.loadLaws(), api.loadPolls(g.current_day), api.loadCampaignToday(g.current_day).catch(() => [])]);
    openCount = evs.length - dec.length;
    const votes = mp.seats > 0 ? laws.filter((l) => l.status === "Abstimmung" && !(l.law_votes || []).some((v) => v.party_id === mp.id)).length : 0;
    const leg = Math.floor((g.current_day - 1) / 10) + 1, mine = polls.find((p) => p.party_id === mp.id);
    const nextElection = g.next_election_day - g.current_day;
    const gov = G.coalition ? "Regierung: " + G.coalition.party_ids.map((i) => esc(pName(i))).join(", ") : "Keine Regierung gebildet";
    const phase = (g.current_day - 1) % 10 >= 7;
    const openBudget = laws.some((l) => l.kind === "haushalt" && ["Entwurf", "Debatte", "Abstimmung"].includes(l.status));
    const tk = (done, label, prog, go) => `<button class="rc" data-go="${go}" style="margin-bottom:8px;padding:10px 14px"><span class="ic" style="width:34px;height:34px;${done ? "background:#0f5132" : ""}">${done ? "✓" : "○"}</span><span><b style="font-size:15px">${label}</b></span><span class="ch" style="font-size:13px">${prog}</span></button>`;
    const tasksHtml = `<div class="sech">Aufgaben heute</div>${tk(evs.length > 0 && openCount === 0, "Entscheidungen treffen", `${dec.length}/${evs.length}`, "news")}${tk(acts.length > 0, "Wahlkampf führen", `${acts.length}/3`, "campaign")}${votes > 0 ? tk(false, "Im Bundestag abstimmen", `${votes} offen`, "parl") : ""}${isChancellor() && !openBudget ? tk(false, "Haushalt einbringen", "optional", "budget") : ""}<p class="sm mu">${phase ? "Wahlkampfphase: Aktionen wirken 1,5-fach. " : ""}Unbeantwortete Entscheidungen zählen am Tagesende als „Nichts tun“.</p>`;
    return `<div class="hero">${DOME}<p class="sm mu" style="margin:0">Willkommen zurück,</p><h1>${esc(G.profile.username)}</h1><p class="mu">Am Spieltag ${g.current_day} steht Deutschland vor neuen Herausforderungen. Führe deine Partei an die Spitze.</p></div>
    <button class="resume" style="--pc:${mp.color}" data-go="news"><span class="ic">${ICON.play}</span><span><b>Spiel fortsetzen</b><span class="sm">${esc(mp.name)} – Legislaturperiode ${leg}</span></span>${badge(openCount)}<span class="ch">${ICON.chev}</span></button>
    ${tasksHtml}
    <div class="tiles"><button class="tile" data-go="laws">${ICON.plus}<b>Gesetz einbringen</b><span class="sm mu">Antrag stellen</span></button><button class="tile" data-go="stats">${ICON.stats}<b>Statistiken</b><span class="sm mu">Entwicklung &amp; Übersicht</span></button></div>
    <div class="sech">Deine Partei</div>
    ${rcard("party", mark(mp), esc(mp.name), `${mp.seats} Sitze${mine ? ` · ${(mine.share * 100).toFixed(1)} % Umfrage` : ""}`, "", `background:${mp.color}`)}
    <div class="sech">Aktuelle Lage</div>
    ${rcard("news", ICON.news, "Nachrichten", "Wichtige Ereignisse und Entwicklungen", badge(openCount))}
    ${rcard("parl", ICON.politics, "Bundestag", "Abstimmungen und Sitzverteilung", badge(votes))}
    ${rcard("coal", ICON.party, "Regierung", gov)}
    <p class="sm mu">Nächster Tageswechsel in <b id="cd"></b>. Nächste Bundestagswahl in ${nextElection} Tag${nextElection === 1 ? "" : "en"}.</p>
    ${g.dev_mode ? '<p id="err" class="err sm"></p><button class="b g" id="dv">Tag vorspulen (Testmodus)</button>' : ""}`;
  },
  async party() {
    const m = G.myParty, s = stats(m), ap = s.approval || {};
    const prof = api.DIMS.map((d, i) => { const v = Number(m[d]); return `<div class="row"><span class="n">${api.DIM_NAMES[i]}</span><div class="bar"><i style="margin-left:${v < 0 ? 50 + v * 50 : 50}%;width:${Math.abs(v) * 50}%;background:${m.color}"></i></div><span class="v">${(v * 100).toFixed(0)}</span></div>`; }).join("");
    const grp = G.groups.map((x) => { const v = Number(ap[String(x.id)] ?? 0.5); return `<div class="row"><span class="n">${esc(x.name)}</span><div class="bar"><i style="width:${(v * 100).toFixed(0)}%;background:${m.color}"></i></div><span class="v">${(v * 100).toFixed(0)} %</span></div>`; }).join("");
    return `<div class="hero" style="background:linear-gradient(160deg,${esc(m.color)}77,#0b1a2b 75%)"><div class="logo" style="background:${esc(m.color)};width:56px;height:56px;border-radius:16px;font-size:24px;margin-bottom:10px">${mark(m).replace('width:44px;height:44px', 'width:56px;height:56px')}</div><h1 style="font-size:30px">${esc(m.name)}</h1><p class="mu" style="max-width:none">${m.seats} Sitze im Bundestag${isChancellor() ? " · stellt den Kanzler" : ""}</p></div>
    ${rcard("settings", ICON.user, "Einstellungen", "Name, Farbe und Logo ändern")}
    <div class="card"><h2>Zufriedenheit der Wählergruppen</h2>${grp}</div>
    <div class="card"><h2>Politisches Profil</h2>${prof}<p class="sm mu">Skala von −100 bis +100. Wirtschaft: positiv = marktliberal. Gesellschaft: positiv = konservativ. Europa: positiv = pro EU. Migration: positiv = restriktiv. Klima: positiv = ambitioniert. Sicherheit: positiv = starker Staat.</p></div>`;
  },
  async more() {
    return `<div class="sech" style="margin-top:4px">Mehr</div>
    ${rcard("settings", ICON.user, "Einstellungen", "Name, Farbe und Logo ändern")}
    ${rcard("chat", ICON.chat, "Chat", "Global, Partei, Koalition und Bundestag")}
    <div class="card"><h3>So funktioniert PolitikSim</h3><p class="sm mu">Jeden Spieltag (24 Stunden) gibt es zwei neue Ereignisse. Deine Entscheidungen verändern die Zufriedenheit der Wählergruppen. Alle 10 Spieltage ist Bundestagswahl. Gesetze kommen zwei Spieltage nach dem Antrag zur Abstimmung. Kanzler kann nur ein echter Spieler werden.</p></div>
    <button class="b g" id="lo" style="width:100%">Abmelden</button>`;
  },
  async news() {
    const g = G.game, evs = await api.loadTodayEvents(g.current_day);
    const [dec, polls] = await Promise.all([api.loadMyDecisions(evs.map((e) => e.id)), api.loadPolls(g.current_day)]);
    const chosen = Object.fromEntries(dec.map((d) => [d.event_id, d.option_index]));
    const nextElection = g.next_election_day - g.current_day;
    const ev = evs.length ? evs.map((e) => `<div class="card"><h3>${esc(e.title)}</h3><p class="mu">${esc(e.description)}</p>
      ${e.options.map((o, i) => `<button class="opt${chosen[e.id] === i ? " sel" : ""}" data-e="${e.id}" data-o="${i}" ${e.id in chosen ? "disabled" : ""}>${esc(o.label)}</button>`).join("")}
      ${e.id in chosen ? '<p class="sm mu">Entscheidung getroffen. Die Wirkung siehst du bei den Wählergruppen.</p>' : ""}</div>`).join("")
      : '<div class="card"><p class="mu">Heute gibt es noch keine Ereignisse. Sie erscheinen mit dem nächsten Tageswechsel.</p></div>';
    const ap = stats(G.myParty).approval || {};
    const grp = G.groups.map((x) => { const v = Number(ap[String(x.id)] ?? 0.5); return `<div class="row"><span class="n">${esc(x.name)}</span><div class="bar"><i style="width:${(v * 100).toFixed(0)}%;background:${G.myParty.color}"></i></div><span class="v">${(v * 100).toFixed(0)} %</span></div>`; }).join("");
    const gov = G.coalition ? `Regierung: ${G.coalition.party_ids.map((i) => esc(pName(i))).join(" + ")} · ${G.coalition.seats} Sitze${G.coalition.is_majority ? "" : " (Minderheitsregierung)"}` : "Keine Regierung gebildet. Koalitionen bildest du nach einer Wahl.";
    return `<div class="card"><h2>Spieltag ${g.current_day}</h2><p class="mu">Nächster Tageswechsel in <b id="cd"></b>. Nächste Bundestagswahl in ${nextElection} Tag${nextElection === 1 ? "" : "en"}.</p><p>${gov}</p></div>
    <div class="grid">${ev}</div><div class="grid"><div class="card"><h2>Umfrage</h2>${polls.length ? bars([...polls].sort((a, b) => b.share - a.share)) : '<p class="mu">Noch keine Umfrage.</p>'}</div><div class="card"><h2>Zufriedenheit der Wählergruppen mit dir</h2>${grp}</div></div>`;
  },
  async parl() {
    const e = G.elections[0];
    const pending = (await api.loadLaws()).filter((l) => l.status === "Abstimmung");
    const res = e ? [...e.election_results].sort((a, b) => b.vote_share - a.vote_share).map((r) => ({ party_id: r.party_id, share: r.vote_share, seats: r.seats })) : [];
    return `<div class="card"><h2>Bundestag</h2>${renderParliament(G.parties)}</div>
    <div class="card"><h2>${e ? `Ergebnis der Wahl an Spieltag ${e.day_number}` : "Noch keine Wahl"}</h2>${bars(res)}<p class="sm mu">Stimmen: 40 % Entscheidungen, 25 % Ideologie, 15 % Debatten, 10 % Gesetzeserfolge, 10 % Zufall. Sitze nach Sainte-Laguë mit 5-%-Hürde.</p></div>
    <div class="card"><h2>Abstimmungen im Bundestag</h2>${pending.length ? pending.map((l) => `<div style="margin-bottom:14px"><b>${esc(l.title)}</b><p class="mu sm" style="margin:0">${esc(l.description)} · Antrag von ${esc(pName(l.author_party_id))}</p>${voteHtml(l)}</div>`).join("") : '<p class="mu">Gerade steht keine Abstimmung an. Gesetze kommen zwei Spieltage nach dem Antrag zur Abstimmung und werden einen Tag später ausgezählt.</p>'}<p id="err" class="err sm"></p></div>`;
  },
  async laws() {
    const laws = await api.loadLaws();
    const cls = (s) => (s === "Angenommen" ? "ok" : s === "Abgelehnt" ? "no" : s === "Abstimmung" ? "go" : "");
    const list = laws.length ? laws.map((l) => `<div class="card" style="margin-bottom:10px"><div class="top" style="margin:0"><b>${esc(l.title)}</b>${l.kind === "haushalt" ? ' <span class="pill">Haushalt</span>' : ""}<span class="sp"></span><span class="pill ${cls(l.status)}">${l.status}</span></div><p class="mu sm">${esc(l.description)}</p><p class="sm">Antrag von <b>${esc(pName(l.author_party_id))}</b> an Spieltag ${l.proposed_day}${l.yes_seats != null ? ` · Ja ${l.yes_seats} / Nein ${l.no_seats}` : ""}</p>${voteHtml(l)}</div>`).join("") : '<p class="mu">Noch keine Gesetzesanträge. Stelle den ersten Antrag.</p>';
    return `<div class="grid"><div class="card"><h2>Gesetzesantrag stellen</h2><label for="ln">Gesetzesname</label><input id="ln" maxlength="80"><label for="ld">Beschreibung (mindestens 10 Zeichen)</label><textarea id="ld" rows="4" maxlength="500"></textarea><p id="err" class="err sm"></p><button class="b" id="pl">Antrag einbringen</button><p class="sm mu" style="margin-top:12px">Ablauf: Entwurf, Debatte, Abstimmung, dann Annahme oder Ablehnung. Es entscheidet die einfache Mehrheit der Sitze.</p></div><div><h2>Gesetze</h2>${list}</div></div>`;
  },
  async coal() {
    const e = G.elections[0], mp = G.myParty;
    if (G.coalition) {
      return `<div class="card"><h2>${isChancellor() ? "Kanzleramt" : "Regierung"}</h2><p>Kanzler ist <b>${esc(pName(G.coalition.chancellor_party_id))}</b>. Koalition: <b>${G.coalition.party_ids.map((i) => esc(pName(i))).join(", ")}</b> mit ${G.coalition.seats} Sitzen${G.coalition.is_majority ? " (Mehrheit)" : " (Minderheitsregierung)"}. Regierung seit Spieltag ${G.coalition.formed_day}.</p>
      ${isChancellor() ? '<p id="err" class="err sm"></p><button class="b" id="sd">Sonderdebatte ausrufen</button><p class="sm mu" style="margin-top:8px">Alle 3 Tage möglich. Ein Kanzler kann nur ein echter Spieler sein.</p>' : ""}</div>`;
    }
    if (e && mp.seats > 0) {
      const ai = G.parties.filter((p) => p.is_ai && p.seats > 0);
      const inv = (await api.loadInvites()).filter((i) => i.election_id === e.id);
      const humans = G.parties.filter((p) => !p.is_ai && p.id !== mp.id && p.seats > 0);
      const accepted = humans.filter((h) => inv.some((i) => i.from_party_id === mp.id && i.to_party_id === h.id && i.status === "angenommen"));
      coalBase = mp.seats + accepted.reduce((s, h) => s + h.seats, 0);
      const incoming = inv.filter((i) => i.to_party_id === mp.id && i.status === "offen");
      const incomingHtml = incoming.length ? `<h3>Einladungen an dich</h3>${incoming.map((i) => `<div class="row"><span class="n" style="width:auto;flex:1"><i class="dot" style="background:${pCol(i.from_party_id)}"></i> ${esc(pName(i.from_party_id))} lädt dich in eine Koalition ein</span><button class="b" data-ia="${i.id}">Annehmen</button><button class="b g" data-ir="${i.id}">Ablehnen</button></div>`).join("")}<p class="sm mu">Wenn du annimmst, wirst du Koalitionspartner. Kanzler wird, wer die Koalition bildet.</p>` : "";
      const humanHtml = humans.length ? `<h3>Andere Spieler einladen</h3>${humans.map((h) => { const st = inv.find((i) => i.from_party_id === mp.id && i.to_party_id === h.id)?.status; return `<div class="row"><span class="n" style="width:auto;flex:1"><i class="dot" style="background:${h.color}"></i> ${esc(h.name)} · ${h.seats} Sitze ${st ? `<span class="pill ${st === "angenommen" ? "ok" : st === "abgelehnt" ? "no" : "go"}">${st}</span>` : ""}</span><button class="b g" data-inv="${h.id}">${st ? "Erneut einladen" : "Einladen"}</button></div>`; }).join("")}` : "";
      const items = ai.map((p) => { const d = dist(p, mp), w = d < 0.65 ? 2 : d < 1 ? 1 : 0; return `<label style="display:flex;gap:10px;align-items:center;color:var(--tx);font-size:15px;margin-bottom:10px"><input type="checkbox" class="cp" value="${p.id}" data-s="${p.seats}" data-w="${w}"> <i class="dot" style="background:${p.color}"></i> ${esc(p.name)} · ${p.seats} Sitze <span class="pill ${w === 2 ? "ok" : w === 1 ? "go" : "no"}">${w === 2 ? "bereit" : w === 1 ? "verhandelt" : "lehnt ab"}</span></label>`; }).join("");
      return `<div class="card"><h2>Koalition bilden</h2><p class="mu">Du hast ${mp.seats} Sitze. Für eine Mehrheit brauchst du 226 Sitze. Gelingt das nicht, regierst du als Minderheitsregierung. Wer die Koalition bildet, wird Kanzler.</p>${incomingHtml}${humanHtml}<h3>KI-Parteien</h3>${items}<p id="sum" class="mu">Gesamt: ${coalBase} Sitze</p><p id="err" class="err sm"></p><button class="b" id="fc">Koalition bilden und Kanzler werden</button></div>`;
    }
    return '<div class="card"><h2>Koalition</h2><p class="mu">Deine Partei sitzt aktuell nicht im Bundestag. Neue Parteien ziehen bei der nächsten Wahl ein, wenn sie mindestens 5 % erreichen.</p></div>';
  },
  async deb() {
    const ds = await api.loadOpenDebates();
    if (!ds.length) return '<div class="card"><h2>Debatten</h2><p class="mu">Gerade ist keine Debatte offen. Pro Legislatur gibt es mindestens 6 Debatten.</p></div>';
    const out = [];
    for (const d of ds) {
      const msgs = await api.loadDebateMessages(d.id);
      out.push(`<div class="card"><h2>${d.law_id ? "Gesetzesdebatte: " + esc(d.chancellor_topics[0] || "") : d.is_special ? "Sonderdebatte" : "Debatte " + d.number}</h2>
      ${d.law_id ? '<p class="sm mu">Bis zur Abstimmung kannst du hier für oder gegen das Gesetz argumentieren. Überzeugende Beiträge können unentschlossene KI-Parteien umstimmen.</p>' : `<p class="sm mu">Zufallsthemen: ${d.random_topics.map(esc).join(", ") || "keine"}<br>Themen des Kanzlers: ${d.chancellor_topics.map(esc).join(", ") || "noch nicht gesetzt"}</p>`}
      ${isChancellor() && !d.law_id ? `<div style="display:flex;gap:8px"><input id="t1-${d.id}" placeholder="Kanzler-Thema 1" maxlength="60" value="${esc(d.chancellor_topics[0] || "")}"><input id="t2-${d.id}" placeholder="Kanzler-Thema 2" maxlength="60" value="${esc(d.chancellor_topics[1] || "")}"><button class="b g" data-ct="${d.id}" style="height:44px">Setzen</button></div>` : ""}
      <div class="chat">${msgs.map((m) => `<div class="msg"><b style="color:${esc(m.parties?.color)}">${esc(m.parties?.name)}${m.is_ai ? " (KI)" : ""}</b> ${m.stance ? `<span class="pill">${m.stance}</span> ` : ""}${esc(m.body)}</div>`).join("") || '<span class="mu">Noch keine Beiträge.</span>'}</div>
      <div style="display:flex;gap:8px">${d.law_id ? `<select id="st-${d.id}" style="width:auto;margin:0"><option value="dafür">Dafür</option><option value="dagegen">Dagegen</option><option value="neutral">Neutral</option></select>` : ""}<input id="dm-${d.id}" maxlength="500" placeholder="Beitrag schreiben" style="margin:0"><button class="b" data-dm="${d.id}">Senden</button></div></div>`);
    }
    return '<p id="err" class="err sm"></p>' + out.join("");
  },
  async chat() {
    const tabs = CHANNELS.filter((c) => c[0] !== "coalition" || G.coalition).map((c) => `<button data-c="${c[0]}" class="${c[0] === chan ? "on" : ""}">${c[1]}</button>`).join("");
    return `<div class="card"><h2>Chat</h2><div class="tabs">${tabs}</div><div class="chat" id="cl"></div><p id="err" class="err sm"></p><div style="display:flex;gap:8px"><input id="ci" maxlength="300" placeholder="Nachricht schreiben" style="margin:0"><button class="b" id="cs">Senden</button></div></div>`;
  },
  async settings() {
    const m = G.myParty;
    return `<div class="grid"><div class="card"><h2>Partei</h2>
    <label for="sn">Parteiname</label><input id="sn" maxlength="40" value="${esc(m.name)}">
    <label for="sc">Parteifarbe</label><input id="sc" type="color" value="${esc(m.color)}">
    <label for="sl">Neues Logo (optional, bis 150 KB)</label><input id="sl" type="file" accept="image/*">
    ${m.logo_url ? `<p class="sm"><img class="logo" src="${esc(m.logo_url)}" alt="" style="display:inline-flex;vertical-align:middle"> Aktuelles Logo <label style="display:inline;margin-left:12px"><input type="checkbox" id="rl"> Logo entfernen</label></p>` : ""}
    <p id="err" class="err sm"></p><button class="b" id="sp">Speichern</button></div>
    <div class="card"><h2>Spieler</h2><label for="su">Benutzername</label><input id="su" maxlength="30" value="${esc(G.profile.username)}">
    <p id="err2" class="err sm"></p><button class="b" id="sus">Speichern</button>
    <p class="sm mu" style="margin-top:12px">Politische Positionen, Sitze und Statistiken lassen sich hier nicht ändern.</p></div></div>`;
  },
  async stats() {
    const s = stats(G.myParty);
    const hist = G.elections.map((e) => `<div class="row"><span class="n">Tag ${e.day_number}</span><span>${[...e.election_results].sort((a, b) => b.vote_share - a.vote_share).slice(0, 3).map((r) => `${esc(pName(r.party_id))} ${(r.vote_share * 100).toFixed(0)} %`).join(" · ")}</span></div>`).join("");
    const prof = api.DIMS.map((d, i) => { const v = Number(G.myParty[d]); return `<div class="row"><span class="n">${api.DIM_NAMES[i]}</span><div class="bar"><i style="margin-left:${v < 0 ? 50 + v * 50 : 50}%;width:${Math.abs(v) * 50}%;background:${G.myParty.color}"></i></div><span class="v">${(v * 100).toFixed(0)}</span></div>`; }).join("");
    return `<div class="card"><h2>Statistiken von ${esc(G.myParty.name)}</h2><div class="st"><div><b>${s.elections_won ?? 0}</b>Gewonnene Wahlen</div><div><b>${s.chancellorships ?? 0}</b>Kanzlerschaften</div><div><b>${s.laws_passed ?? 0}</b>Gesetze</div><div><b>${(Number(s.best_share ?? 0) * 100).toFixed(1)} %</b>Höchste Zustimmung</div><div><b>${s.longest_gov_days ?? 0} Tage</b>Längste Regierungszeit</div></div></div>
    <div class="card"><h2>Wahlhistorie</h2>${hist || '<p class="mu">Noch keine Wahl.</p>'}</div>
    <div class="card"><h2>Dein politisches Profil</h2>${prof}<p class="sm mu">Skala von −100 bis +100. Wirtschaft: positiv = marktliberal. Gesellschaft: positiv = konservativ. Europa: positiv = pro EU. Migration: positiv = restriktiv. Klima: positiv = ambitioniert. Sicherheit: positiv = starker Staat.</p></div>`;
  },
};

/* ---------- Ereignisse nach dem Rendern ---------- */
const after = {
  campaign() {
    document.querySelectorAll("[data-ca]").forEach((b) => b.onclick = guard(async () => {
      await api.campaignAction(b.dataset.ca, b.dataset.one === "1" ? Number($("#cg").value) : null);
      G = await api.loadGame(); render();
    }));
  },
  budget() {
    const bp = $("#bp"); if (!bp) return;
    bp.onclick = guard(async () => {
      const { budget: b } = await api.loadBudget();
      const items = {}, parts = [];
      document.querySelectorAll(".bi").forEach((i) => {
        const k = i.dataset.k, v = Number(i.value);
        if (!Number.isFinite(v) || v <= 0) throw new Error("Bitte gültige Beträge eingeben.");
        items[k] = v; const d = Math.round(v - Number(b.items[k])); if (d) parts.push(`${k} ${d > 0 ? "+" : ""}${d} Mrd.`);
      });
      const tax = Number($("#bt").value);
      await api.proposeBudget(items, tax, `Haushaltsentwurf des Kanzlers: Steuerquote ${b.tax_rate} → ${tax} %${parts.length ? "; " + parts.join(", ") : ""}.`);
      render();
    });
  },
  home() {
    const dv = $("#dv");
    if (dv) dv.onclick = guard(async () => { dv.disabled = true; dv.textContent = "Wird vorgespult …"; await api.devAdvance(1, TICK_FUNCTION); G = await api.loadGame(); render(); });
    clock();
  },
  more() { $("#lo").onclick = guard(async () => { await api.signOut(); location.reload(); }); },
  settings() {
    $("#sp").onclick = guard(async () => {
      await api.updateParty({ name: $("#sn").value, color: $("#sc").value, logoFile: $("#sl").files[0] || null, removeLogo: !!$("#rl")?.checked });
      G = await api.loadGame(); render();
    });
    $("#sus").onclick = async () => {
      try { await api.updateUsername($("#su").value); G = await api.loadGame(); render(); } catch (e) { $("#err2").textContent = e.message; }
    };
  },
  parl() { bindVotes(); },
  news() {
    document.querySelectorAll(".opt[data-e]").forEach((b) => b.onclick = guard(async () => { await api.decide(b.dataset.e, Number(b.dataset.o)); G = await api.loadGame(); render(); }));
    const dv = $("#dv");
    if (dv) dv.onclick = guard(async () => { dv.disabled = true; dv.textContent = "Wird vorgespult …"; await api.devAdvance(1, TICK_FUNCTION); G = await api.loadGame(); render(); });
    clock();
  },
  laws() {
    $("#pl").onclick = guard(async () => { await api.proposeLaw($("#ln").value, $("#ld").value); render(); });
    bindVotes();
  },
  coal() {
    const fc = $("#fc"), sd = $("#sd");
    document.querySelectorAll("[data-inv]").forEach((b) => b.onclick = guard(async () => { await api.inviteParty(b.dataset.inv); render(); }));
    document.querySelectorAll("[data-ia]").forEach((b) => b.onclick = guard(async () => { await api.answerInvite(b.dataset.ia, true); render(); }));
    document.querySelectorAll("[data-ir]").forEach((b) => b.onclick = guard(async () => { await api.answerInvite(b.dataset.ir, false); render(); }));
    document.querySelectorAll(".cp").forEach((c) => c.onchange = () => {
      const t = [...document.querySelectorAll(".cp:checked")].filter((x) => x.dataset.w !== "0").reduce((s, x) => s + Number(x.dataset.s), coalBase);
      $("#sum").textContent = `Gesamt: ${t} Sitze${t >= 226 ? " (Mehrheit)" : " (keine Mehrheit)"}`;
    });
    if (fc) fc.onclick = guard(async () => { await api.formCoalition([...document.querySelectorAll(".cp:checked")].map((x) => x.value)); G = await api.loadGame(); render(); });
    if (sd) sd.onclick = guard(async () => { await api.startSpecialDebate(); tab = "deb"; render(); });
  },
  deb() {
    document.querySelectorAll("[data-dm]").forEach((b) => b.onclick = guard(async () => {
      const i = $("#dm-" + b.dataset.dm); if (!i.value.trim()) return;
      const st = document.querySelector("#st-" + b.dataset.dm)?.value ?? null; await api.sendDebateMessage(b.dataset.dm, i.value, st); render(); setTimeout(() => { if (tab === "deb") render(); }, 4000);
    }));
    document.querySelectorAll("[data-ct]").forEach((b) => b.onclick = guard(async () => {
      const id = b.dataset.ct, t = [$("#t1-" + id).value.trim(), $("#t2-" + id).value.trim()].filter(Boolean);
      await api.setChancellorTopics(id, t); render();
    }));
  },
  chat() {
    document.querySelectorAll(".tabs button").forEach((b) => b.onclick = () => { chan = b.dataset.c; render(); });
    const send = guard(async () => {
      const i = $("#ci"), t = i.value.trim(); if (!t) return;
      await api.sendChat(chan, t, { partyId: G.myParty.id, coalitionId: G.coalition?.id ?? null, authorName: `${G.profile.username} (${G.myParty.name})` });
      i.value = "";
    });
    $("#cs").onclick = send; $("#ci").onkeydown = (e) => { if (e.key === "Enter") send(); };
    api.loadChat(chan, { partyId: G.myParty.id, coalitionId: G.coalition?.id ?? null }).then((r) => { chatRows = r; drawChat(); }).catch((e) => say(e.message));
  },
};
function drawChat() {
  const c = $("#cl"); if (!c) return;
  c.innerHTML = chatRows.map((m) => `<div class="msg"><b${m.is_ai ? "" : ""}>${esc(m.author_name)}</b> ${esc(m.body)}</div>`).join("") || '<span class="mu">Noch keine Nachrichten.</span>';
  c.scrollTop = c.scrollHeight;
}
function clock() {
  const el = $("#cd"); if (!el || !G) return;
  const s = Math.max(0, Math.floor((new Date(G.game.started_at).getTime() + G.game.current_day * DAY - Date.now()) / 1000));
  el.textContent = `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
setInterval(clock, 1000);
// Neuen Spieltag erkennen
setInterval(guard(async () => {
  if (!G || !G.myParty) return;
  const fresh = await api.loadGame();
  if (fresh.game.current_day !== G.game.current_day) { G = fresh; render(); }
}), 60000);

boot().catch((e) => { $("#app").innerHTML = `<div class="center card"><h2>Fehler beim Start</h2><p class="err">${esc(e.message)}</p></div>`; });