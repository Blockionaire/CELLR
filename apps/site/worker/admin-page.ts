import { QUESTIONS } from "../src/survey";
import { SEND } from "./send";

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#0e090b;color:#f4ece6;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 20px 80px}header{display:flex;flex-wrap:wrap;gap:12px;align-items:end;justify-content:space-between}
h1{margin:0;font:400 38px/1.1 Georgia,"Times New Roman",serif}h2{margin:44px 0 14px;font:400 26px/1.1 Georgia,"Times New Roman",serif}
.soft{color:#b5a8a3}a.btn,button{min-height:40px;padding:0 16px;border:1px solid rgb(255 255 255/.28);border-radius:99px;background:none;color:inherit;font:inherit;font-size:15px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
button:hover,a.btn:hover{border-color:#e6c98e}button:disabled{opacity:.5;cursor:default}button.sure{background:#a63a3a;border-color:#a63a3a}:focus-visible{outline:2px solid #e6c98e;outline-offset:2px}
.sums{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:26px 0 0;padding:0;list-style:none}.sums li,.box{background:#1b1114;border-radius:16px;padding:16px 18px}
.sums b{display:block;font:400 34px/1.1 Georgia,"Times New Roman",serif;color:#e6c98e}
input{width:100%;height:46px;margin:0 0 14px;padding:0 18px;border:1px solid rgb(255 255 255/.28);border-radius:99px;background:#1b1114;color:inherit;font:inherit}
#rows{display:grid;gap:10px;margin:0;padding:0;list-style:none}#rows li{background:#1b1114;border-radius:16px;padding:16px 18px;display:grid;grid-template-columns:54px 1fr auto;gap:4px 14px;align-items:center}
.no{font:400 26px/1 Georgia,"Times New Roman",serif;color:#e6c98e}.who{min-width:0;overflow-wrap:anywhere}.who b{font-weight:600}.who p{margin:2px 0 0;font-size:14px}.ok{color:#9fd3a5}.wait{color:#e9c27c}
.do{display:flex;flex-wrap:wrap;gap:8px;justify-content:end}#say{min-height:1.5em;margin:14px 0 0;color:#e9c27c}
.qs{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}.box h3{margin:0 0 10px;font-size:16px;font-weight:600}.bar{display:grid;grid-template-columns:1fr auto;font-size:14px;gap:0 10px;margin:0 0 9px}
.bar i{grid-column:1/-1;height:6px;border-radius:9px;background:rgb(255 255 255/.1);overflow:hidden}.bar i::after{content:"";display:block;height:100%;width:var(--w);background:#d9b873;border-radius:9px}
@media(max-width:640px){#rows li{grid-template-columns:44px 1fr}.do{grid-column:1/-1;justify-content:start}}`;

const SCRIPT = `${SEND}
const Q = ${JSON.stringify(QUESTIONS)};
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const when = (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const label = (q, a) => q.options.find(([id]) => id === a)?.[1] ?? a;
let all = [], spots = 100;

async function load() {
  const answer = await send("/admin/signups");
  if (answer.status === 401) return location.reload();
  if (!answer.ok) throw new Error();
  ({ signups: all, spots } = await answer.json());
  draw();
}
const WHY = { "just-sent": "That email went out less than 10 minutes ago.", confirmed: "This address is confirmed already.", mail: "The email could not be sent. Try again later.", gone: "This signup is gone already." };
async function act(path, id, done) {
  $("say").textContent = "";
  let text = done;
  try {
    const answer = await send("/admin/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    if (answer.status === 401) return location.reload();
    if (!answer.ok) text = WHY[(await answer.json()).error] ?? "That didn’t work. Try again.";
    await load();
  } catch { text = "That didn’t work. Check your connection."; }
  $("say").textContent = text;
}
function row(s) {
  const li = el("li"), who = el("div", undefined, "who"), act1 = el("div", undefined, "do");
  who.append(el("b", s.email));
  const state = el("p", s.confirmed ? "Confirmed " + when(s.confirmed) : s.mailed ? "Not confirmed yet, emailed " + when(s.mailed) : "Email not sent yet", s.confirmed ? "ok" : "wait");
  who.append(state, el("p", "Signed up " + when(s.created), "soft"));
  const said = Q.filter((q) => s.answers[q.id]).map((q) => label(q, s.answers[q.id]));
  if (said.length) who.append(el("p", said.join(" · ")));
  if (!s.confirmed) {
    const mail = el("button", s.mailed ? "Send email again" : "Send email");
    mail.onclick = () => { mail.disabled = true; act("mail", s.id, "Sent to " + s.email + "."); };
    act1.append(mail);
  }
  const gone = el("button", "Delete");
  gone.onclick = () => {
    if (gone.className !== "sure") { gone.className = "sure"; gone.textContent = "Delete for good?"; setTimeout(() => { gone.className = ""; gone.textContent = "Delete"; }, 4000); return; }
    gone.disabled = true;
    act("remove", s.id, s.email + " is deleted.");
  };
  act1.append(gone);
  li.append(el("span", s.founder ?? "–", "no"), who, act1);
  return li;
}
function draw() {
  const word = $("find").value.trim().toLowerCase();
  const sums = [[all.length, "signed up"], [all.filter((s) => s.confirmed).length, "confirmed"], [spots - all.filter((s) => s.founder).length, "founding spots left"], [all.filter((s) => Q.every((q) => s.answers[q.id])).length, "answered every question"]];
  $("sums").replaceChildren(...sums.map(([n, t]) => { const li = el("li"); li.append(el("b", n), t); return li; }));
  const shown = all.filter((s) => s.email.includes(word) || String(s.founder) === word);
  $("rows").replaceChildren(...shown.map(row));
  $("none").textContent = all.length ? (shown.length ? "" : "Nobody found.") : "Nobody has signed up yet.";
  $("qs").replaceChildren(...Q.map((q) => {
    const box = el("div", undefined, "box"), given = all.filter((s) => s.answers[q.id]);
    box.append(el("h3", q.ask));
    for (const [id, text] of q.options) {
      const n = given.filter((s) => s.answers[q.id] === id).length, bar = el("div", undefined, "bar"), line = el("i");
      line.style.setProperty("--w", (given.length ? (100 * n) / given.length : 0) + "%");
      bar.append(el("span", text), el("span", n), line);
      box.append(bar);
    }
    return box;
  }));
}
$("find").oninput = draw;
load().catch(() => { $("none").textContent = "The list could not be loaded. Reload the page."; });`;

/** The page of /admin. Names and answers are put in as text by its script, never as HTML. */
export const view = (
  nonce: string,
  preview: boolean,
) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>CELLR waitlist</title><style nonce="${nonce}">${STYLE}</style></head>
<body><main><header><div><h1>Waitlist</h1><span class="soft">${preview ? "Test version: these are not the real signups" : "Everyone who signed up on the website"}</span></div><a class="btn" href="/admin/signups.csv" download>Download for Excel</a></header>
<ul class="sums" id="sums"></ul>
<h2>People</h2><input id="find" type="search" placeholder="Search by email or founder number" aria-label="Search by email or founder number" autocomplete="off"><ul id="rows"></ul><p id="none" class="soft">Loading…</p><p id="say" role="status"></p>
<h2>What they answered</h2><div class="qs" id="qs"></div></main>
<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
