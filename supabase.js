// PolitikSim – supabase.js
// ES-Modul. Einbindung: <script type="module"> import * as api from "./supabase.js"; api.initSupabase(URL, ANON_KEY);
// URL und anon key findest du in Supabase unter Project Settings > API.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";

export const DIMS = ["eco", "soc", "eu", "mig", "kli", "sich"];
export const DIM_NAMES = ["Wirtschaft", "Gesellschaft", "Europa", "Migration", "Klima", "Sicherheit"];

// Politiktest: [Text, Dimensionsindex, Vorzeichen]
export const QUESTIONS = [
  ["Der Staat soll Unternehmen stärker regulieren.", 0, -1],
  ["Die Steuern für Spitzenverdiener sollten sinken.", 0, 1],
  ["Der Staat soll traditionelle Familienmodelle stärker fördern.", 1, 1],
  ["Gesellschaftliche Vielfalt und Selbstbestimmung sollen weiter gestärkt werden.", 1, -1],
  ["Deutschland soll mehr Kompetenzen an die EU abgeben.", 2, 1],
  ["Die Zahl der Asylbewerber muss deutlich begrenzt werden.", 3, 1],
  ["Der CO₂-Preis soll steigen, auch wenn Energie dadurch teurer wird.", 4, 1],
  ["Polizei und Videoüberwachung sollen ausgebaut werden.", 5, 1],
  ["Die Bundeswehr braucht dauerhaft mehr Geld.", 5, 1],
  ["Die Zuwanderung von Fachkräften soll erleichtert werden.", 3, -1],
];
// Antwortwerte: Stimme zu 1, Eher zu 0.5, Neutral 0, Eher nicht -0.5, Stimme nicht zu -1
export const ANSWERS = [["Stimme zu", 1], ["Eher zu", 0.5], ["Neutral", 0], ["Eher nicht", -0.5], ["Stimme nicht zu", -1]];

let db = null;
let fnName = "daily-tick"; // Slug der Edge Function, siehe config.js
export const setFunctionName = (n) => { fnName = n; };
export function initSupabase(url, anonKey) {
  db = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  return db;
}
const client = () => {
  if (!db) throw new Error("initSupabase(url, anonKey) wurde noch nicht aufgerufen.");
  return db;
};
const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

/* ---------- Auth ---------- */
export async function signUp(email, password, username) {
  const data = unwrap(await client().auth.signUp({ email, password, options: { data: { username } } }));
  return data.user;
}
export async function signIn(email, password) {
  return unwrap(await client().auth.signInWithPassword({ email, password })).user;
}
export const signOut = async () => { unwrap(await client().auth.signOut()); };
export async function currentUser() {
  // getSession wirft keinen Fehler, wenn niemand eingeloggt ist (getUser tut das)
  const { data, error } = await client().auth.getSession();
  if (error) throw new Error(error.message);
  return data.session?.user ?? null;
}
export const onAuthChange = (cb) => client().auth.onAuthStateChange((_event, session) => cb(session?.user ?? null));

/* ---------- Politiktest und Parteigründung ---------- */
// answers: Array mit 10 Werten aus ANSWERS, in Reihenfolge von QUESTIONS
export function computeProfile(answers) {
  if (answers.length !== QUESTIONS.length) throw new Error("Es müssen alle 10 Fragen beantwortet sein.");
  const sum = Array(6).fill(0), cnt = Array(6).fill(0);
  QUESTIONS.forEach((q, i) => { sum[q[1]] += answers[i] * q[2]; cnt[q[1]]++; });
  const out = {};
  DIMS.forEach((d, i) => { out[d] = cnt[i] ? Math.round((sum[i] / cnt[i]) * 1000) / 1000 : 0; });
  return out;
}

export async function createParty({ name, color, logoFile, answers }) {
  const user = await currentUser();
  if (!user) throw new Error("Bitte zuerst einloggen.");
  let logo_url = null;
  if (logoFile) {
    if (logoFile.size > 150000) throw new Error("Das Logo darf höchstens 150 KB groß sein.");
    const ext = (logoFile.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${user.id}/logo.${ext}`;
    unwrap(await client().storage.from("party-logos").upload(path, logoFile, { upsert: true }));
    logo_url = client().storage.from("party-logos").getPublicUrl(path).data.publicUrl;
  }
  const row = { owner_id: user.id, name, color, logo_url, is_ai: false, ...computeProfile(answers) };
  return unwrap(await client().from("parties").insert(row).select().single());
}

/* ---------- Spielzustand ---------- */
export async function loadGame() {
  const user = await currentUser();
  const [state, parties, profile, elections, coalition, groups] = await Promise.all([
    client().from("game_state").select("*").eq("id", 1).maybeSingle(),
    client().from("parties").select("*, party_stats(*)").order("seats", { ascending: false }),
    user ? client().from("profiles").select("*").eq("id", user.id).maybeSingle() : { data: null, error: null },
    client().from("elections").select("*, election_results(*)").order("day_number", { ascending: false }).limit(10),
    client().from("coalitions").select("*").is("ended_day", null).maybeSingle(),
    client().from("voter_groups").select("*").order("id"),
  ]);
  const p = unwrap(profile);
  if (user && !p) throw new Error("Dein Profil fehlt in der Datenbank. Führe den Reparatur-SQL aus (database_repair.sql) und lade die Seite neu.");
  const list = unwrap(parties);
  return {
    game: unwrap(state) ?? (() => { throw new Error("Die Tabelle game_state ist leer. Führe database_repair.sql aus."); })(),
    parties: list,
    profile: p,
    myParty: p ? list.find((x) => x.id === p.party_id) ?? null : null,
    elections: unwrap(elections),
    coalition: unwrap(coalition),
    groups: unwrap(groups),
  };
}

export async function loadPolls(day) {
  return unwrap(await client().from("polls").select("party_id, share").eq("day_number", day));
}

/* ---------- Ereignisse und Entscheidungen ---------- */
export async function loadTodayEvents(day) {
  return unwrap(await client().from("events").select("*").eq("day_number", day).order("slot"));
}
export async function loadMyDecisions(eventIds) {
  if (!eventIds.length) return [];
  return unwrap(await client().from("daily_decisions").select("event_id, option_index").in("event_id", eventIds));
}
export async function decide(eventId, optionIndex) {
  const user = await currentUser();
  unwrap(await client().from("daily_decisions").insert({ profile_id: user.id, event_id: eventId, option_index: optionIndex }));
}

/* ---------- Gesetze ---------- */
export async function loadLaws() {
  return unwrap(await client().from("laws").select("*, law_votes(*)").order("created_at", { ascending: false }).limit(60));
}
export async function proposeLaw(title, description) {
  const t = title.trim(), d = description.trim();
  if (t.length < 3 || d.length < 10) throw new Error("Name mindestens 3 Zeichen, Beschreibung mindestens 10 Zeichen.");
  // author_party_id, status und proposed_day setzt ein Datenbank-Trigger. Der Wert hier erfüllt nur die NOT-NULL-Regel.
  const user = await currentUser();
  const profile = unwrap(await client().from("profiles").select("party_id").eq("id", user.id).single());
  return unwrap(await client().from("laws").insert({
    title: t, description: d, author_party_id: profile.party_id, proposed_day: 1,
  }).select().single());
}

/* ---------- Koalition und Kanzler ---------- */
export async function formCoalition(partnerPartyIds) {
  return unwrap(await client().rpc("form_coalition", { partner_ids: partnerPartyIds }));
}

/* ---------- Debatten ---------- */
export async function loadOpenDebates() {
  return unwrap(await client().from("debates").select("*").is("closed_day", null).order("created_at", { ascending: false }));
}
export async function loadDebateMessages(debateId) {
  return unwrap(await client().from("debate_messages").select("*, parties(name,color)")
    .eq("debate_id", debateId).order("created_at").limit(200));
}
export async function sendDebateMessage(debateId, body, stance = null) {
  const user = await currentUser();
  const profile = unwrap(await client().from("profiles").select("party_id").eq("id", user.id).single());
  unwrap(await client().from("debate_messages").insert({
    debate_id: debateId, party_id: profile.party_id, profile_id: user.id, is_ai: false, body: body.trim(), stance,
  }));
  aiReply({ kind: "debate", debateId, text: body.trim() }).catch(() => {});
}
export async function startSpecialDebate(chancellorTopics = []) {
  return unwrap(await client().from("debates").insert({
    legislature: 1, number: 1, opened_day: 1, chancellor_topics: chancellorTopics.slice(0, 2),
  }).select().single()); // Trigger setzt die echten Werte
}
export async function setChancellorTopics(debateId, topics) {
  unwrap(await client().from("debates").update({ chancellor_topics: topics.slice(0, 2) }).eq("id", debateId));
}

/* ---------- Chat ---------- */
// channel: "global" | "party" | "coalition" | "bundestag"
export async function loadChat(channel, { partyId = null, coalitionId = null, limit = 80 } = {}) {
  let q = client().from("chat_messages").select("*").eq("channel", channel);
  if (channel === "party") q = q.eq("party_id", partyId);
  if (channel === "coalition") q = q.eq("coalition_id", coalitionId);
  const rows = unwrap(await q.order("created_at", { ascending: false }).limit(limit));
  return rows.reverse();
}
export async function sendChat(channel, body, { partyId = null, coalitionId = null, authorName }) {
  const user = await currentUser();
  const text = body.trim();
  if (!text) return;
  unwrap(await client().from("chat_messages").insert({
    channel, body: text, author_name: authorName, profile_id: user.id, is_ai: false,
    party_id: channel === "party" ? partyId : null,
    coalition_id: channel === "coalition" ? coalitionId : null,
  }));
  // KI-Parteien antworten (im Hintergrund; Fehler brechen das Senden nicht ab)
  if (channel !== "party") {
    aiReply({ kind: "chat", channel, coalitionId, text }).catch(async () => {
      try { await client().rpc("ai_chat_reply", { p_channel: channel, p_coalition_id: channel === "coalition" ? coalitionId : null }); } catch (_e) { /* ignorieren */ }
    });
  }
}

// Antwort einer KI-Partei auf eine Spielernachricht. payload: { kind: "chat"|"debate", channel, coalitionId, debateId, text }
export async function aiReply(payload) {
  const res = await client().functions.invoke(fnName, { body: { action: "ai_reply", ...payload } });
  if (res.error) throw new Error(res.error.message);
  if (res.data && res.data.ok === false) throw new Error(res.data.error);
}

/* ---------- Einstellungen ---------- */
// Ändert Name, Farbe und Logo der eigenen Partei. Nicht übergebene Felder bleiben unverändert.
export async function updateParty({ name, color, logoFile = null, removeLogo = false }) {
  const user = await currentUser();
  const profile = unwrap(await client().from("profiles").select("party_id").eq("id", user.id).single());
  const patch = {};
  if (name !== undefined) {
    const n = name.trim();
    if (n.length < 2 || n.length > 40) throw new Error("Der Parteiname braucht 2 bis 40 Zeichen.");
    patch.name = n;
  }
  if (color !== undefined) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) throw new Error("Ungültige Farbe.");
    patch.color = color;
  }
  if (logoFile) {
    if (logoFile.size > 150000) throw new Error("Das Logo darf höchstens 150 KB groß sein.");
    const ext = (logoFile.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${user.id}/logo.${ext}`;
    unwrap(await client().storage.from("party-logos").upload(path, logoFile, { upsert: true }));
    patch.logo_url = client().storage.from("party-logos").getPublicUrl(path).data.publicUrl + "?v=" + Date.now();
  } else if (removeLogo) {
    patch.logo_url = null;
  }
  const { error } = await client().from("parties").update(patch).eq("id", profile.party_id);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "Dieser Parteiname ist schon vergeben." : error.message);
}
export async function updateUsername(username) {
  const user = await currentUser();
  const n = username.trim();
  if (n.length < 2 || n.length > 30) throw new Error("Der Benutzername braucht 2 bis 30 Zeichen.");
  const { error } = await client().from("profiles").update({ username: n }).eq("id", user.id);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "Dieser Benutzername ist schon vergeben." : error.message);
}

/* ---------- Haushalt und Wahlkampf ---------- */
export async function loadBudget() {
  const [b, h] = await Promise.all([
    client().from("state_budget").select("*").eq("id", 1).maybeSingle(),
    client().from("budget_history").select("*").order("day_number", { ascending: false }).limit(8),
  ]);
  return { budget: unwrap(b), history: unwrap(h) };
}
// items: { soziales, gesundheit, bildung, verteidigung, infrastruktur, klima, verwaltung } in Mrd. €, taxRate in % des BIP
export async function proposeBudget(items, taxRate, description) {
  unwrap(await client().rpc("propose_budget", { p_items: items, p_tax: taxRate, p_desc: description }));
}
export async function loadCampaignToday(day) {
  return unwrap(await client().from("campaign_actions").select("*").eq("day_number", day));
}
// action: "plakate" | "kundgebung" | "talkshow" | "social" | "haustuer"; groupId nur für gezielte Aktionen
export async function campaignAction(action, groupId = null) {
  unwrap(await client().rpc("campaign_action", { p_action: action, p_group: groupId }));
}

/* ---------- Koalitionen zwischen echten Spielern ---------- */
export async function loadInvites() {
  return unwrap(await client().from("coalition_invites").select("*").order("created_at", { ascending: false }).limit(50));
}
export async function inviteParty(partyId) { unwrap(await client().rpc("invite_party", { p_party_id: partyId })); }
export async function answerInvite(inviteId, accept) { unwrap(await client().rpc("answer_invite", { p_invite_id: inviteId, p_accept: accept })); }

/* ---------- Abstimmung im Bundestag ---------- */
// vote: "ja" | "nein" | "enthaltung" – zählt mit allen Sitzen der eigenen Fraktion
export async function castVote(lawId, vote) {
  unwrap(await client().rpc("cast_vote", { p_law_id: lawId, p_vote: vote }));
}

/* ---------- Testmodus ---------- */
// Spult einen Spieltag vor und führt den Tageswechsel aus. Der erste Aufruf startet ein noch nicht begonnenes Spiel.
export async function devAdvance(days = 1, functionName = fnName) {
  const { error } = await client().rpc("dev_shift_clock", { p_days: days });
  if (error) throw new Error(error.message);
  const res = await client().functions.invoke(functionName);
  if (res.error) throw new Error(`Die Edge Function "${functionName}" ist nicht erreichbar: ${res.error.message}`);
  if (res.data && res.data.ok === false) throw new Error(res.data.error);
  return res.data;
}
// Gibt eine Funktion zum Beenden des Abos zurück. RLS filtert fremde Kanäle automatisch.
export function subscribeChat(onMessage) {
  const ch = client().channel("chat").on("postgres_changes",
    { event: "INSERT", schema: "public", table: "chat_messages" }, (e) => onMessage(e.new)).subscribe();
  return () => client().removeChannel(ch);
}
export function subscribeTable(table, onChange) {
  const ch = client().channel("t-" + table).on("postgres_changes",
    { event: "*", schema: "public", table }, (e) => onChange(e)).subscribe();
  return () => client().removeChannel(ch);
}