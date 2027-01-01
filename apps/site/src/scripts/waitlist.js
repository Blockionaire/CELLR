// The waitlist on the page. The count and the numbers come from the list itself (worker/).
import { $, EASE, all, calm } from "./dom.js";
import { close, share, show } from "./sheet.js";
import { survey } from "./survey.js";

const ARROW =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>';
const KEY = "cellr-key";
let total = 100,
  taken = null,
  me = null; // taken: the numbers that are gone, null while we do not know; me: my own signup
let key = null;
try {
  key = localStorage.getItem(KEY);
} catch {
  /* private browsing: the e-mail still leads back to the spot */
}
function keep(value) {
  key = value;
  try {
    value ? localStorage.setItem(KEY, value) : localStorage.removeItem(KEY);
  } catch {
    /* as above */
  }
}

/** Fetch that tries again: Safari on a phone loses the first POST after another app was in front (worker/send.ts). */
async function send(path, init) {
  for (let left = 2; ; left--) {
    try {
      return await fetch(path, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (!left) throw error;
      await new Promise((go) => setTimeout(go, left === 2 ? 250 : 1500));
    }
  }
}
async function call(path, body) {
  const answer = await send(
    "/api/waitlist" + path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : { headers: key ? { "x-cellr-key": key } : {} },
  );
  const data = await answer.json();
  if (!answer.ok) throw Object.assign(new Error("waitlist"), { reason: data.error });
  return data;
}
const trouble = (e) =>
  ({
    email: "That email address doesn’t look complete.",
    "slow-down": "That was a lot at once. Try again in a minute.",
    link: "This link no longer works.",
  })[e.reason] ?? "That didn’t work. Check your connection and try again.";

const spotName = (n) => `Row ${Math.ceil(n / 20)}, spot ${((n - 1) % 20) + 1}`;
function update(data) {
  if (!data) return draw();
  total = data.total;
  taken = data.taken;
  if (data.me) me = data.me;
  if (data.key) keep(data.key);
  draw();
}
function draw() {
  // every place that says how many are left, and who you are
  const left = taken ? Math.max(0, total - taken.length) : total,
    mine = me?.founder;
  all(".left", (e) => {
    const text = !taken
      ? `${total} founding spots`
      : left
        ? `<b>${left}</b> of ${total} founding spots left`
        : `All ${total} founding spots are taken`;
    if (e.innerHTML == text) return;
    e.innerHTML = text;
    if (mine && !calm)
      e.firstElementChild?.animate(
        [
          { transform: "translateY(-.7em)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 450, easing: EASE },
      );
  });
  all(".hundred", (e) => {
    e.innerHTML = Array.from(
      { length: total },
      (_, i) => `<i class="${i + 1 == mine ? "me" : taken?.includes(i + 1) ? "on" : ""}"></i>`,
    ).join("");
    e.setAttribute(
      "aria-label",
      taken ? `${taken.length} of ${total} founding spots taken` : `${total} founding spots`,
    );
  });
  const full = !left && !me;
  all("[data-cta]", (e) => {
    e.textContent = full ? "Join the waitlist" : "Claim your spot";
  });
  $("offer").textContent = full ? "The first 100 are in" : "Be one of the first 100";
  $("deal").textContent = full
    ? "CELLR is coming to iPhone. Join the waitlist and we’ll email you when it’s ready."
    : "CELLR is coming to iPhone. What the first 100 get is still a surprise.";
  all(".perks", (e) => {
    e.hidden = full;
  });
  document.body.classList.toggle("in", !!me);
  all(".mine", (b) => {
    b.textContent = mine ? `You’re founder ${mine}. See your spot` : "You’re on the waitlist";
  });
  $("pill").textContent = !me ? "Claim your spot" : mine ? `Founder ${mine}` : "You’re on the list";
}
/** The screen about your spot. Without `say` it says how things stand. */
function welcome(say = {}) {
  const mine = me?.founder;
  $("hi").textContent =
    say.title ?? (mine ? `Founder ${mine} of ${total}` : "You’re on the waitlist");
  $("where").textContent =
    say.text ?? (mine ? `${spotName(mine)} is yours.` : "We’ll email you when CELLR is ready.");
  $("todo").textContent =
    say.todo ??
    (me?.confirmed
      ? "Your email is confirmed. We’ll email you when CELLR is ready."
      : mine
        ? "Tap the link in your email within 48 hours to confirm."
        : "Tap the link in your email to confirm.");
  $("mineRack").hidden = !mine;
  survey(!!key && !!me, me?.answers);
  $("invite").hidden = !me;
  $("try").hidden = !say.link;
  if (say.link) $("try").href = say.link;
  show("welcome");
}

all(".perks li", (e) => e.insertAdjacentHTML("afterbegin", ARROW));
all(".wl", (form) => {
  const input = form.elements.email,
    button = form.querySelector("[data-cta]"),
    err = form.querySelector(".err");
  const wrong = (text) => {
    err.textContent = text;
    input.setAttribute("aria-invalid", "true");
    input.focus();
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (button.ariaBusy == "true") return;
    input.value = input.value.trim();
    if (!input.checkValidity())
      return wrong(
        input.value
          ? "That email address doesn’t look complete."
          : "Fill in your email address first.",
      );
    err.textContent = "";
    input.removeAttribute("aria-invalid");
    button.ariaBusy = "true";
    try {
      const data = await call("", { email: input.value, website: form.elements.website.value });
      input.blur();
      update(data);
      const later = "Your place is saved. The confirmation email follows later.";
      if (data.known)
        welcome({
          title: "You’re already on the list",
          text: "Open the link in our email to see your spot.",
          todo: data.mailed ? "Can’t find it? Look in your spam folder too." : later,
          link: data.previewLink,
        });
      else welcome({ todo: data.mailed ? undefined : later, link: data.previewLink });
    } catch (error) {
      wrong(trouble(error));
    } finally {
      button.ariaBusy = null;
    }
  });
  input.addEventListener("input", () => {
    err.textContent = "";
    input.removeAttribute("aria-invalid");
  });
  form.querySelector(".mine").onclick = () => welcome();
});
$("pill").onclick = (e) => {
  if (me) {
    e.preventDefault();
    welcome();
  }
};
addEventListener("cellr:answer", async ({ detail }) => {
  // the survey shows the next question at once; only a failed save comes back to it
  try {
    await call("/answer", { key, question: detail.question, answer: detail.answer });
    if (me) me.answers = { ...me.answers, [detail.question]: detail.answer };
  } catch (error) {
    detail.failed(trouble(error));
  }
});
$("bring").onclick = () =>
  share("I’m on the list for CELLR, an app for your wine cellar. Join me?", $("shared"));

// ---------- the links in the e-mail: /#confirm=… and /#leave=…
async function fromMail() {
  const [, what, link] = location.hash.match(/^#(confirm|leave)=([\w-]+)$/) ?? [];
  if (!link) return false;
  history.replaceState(null, "", location.pathname); // the link is a key: it does not stay in the address bar
  if (what == "leave") {
    $("stuck").textContent = "";
    $("stay").onclick = close;
    $("go").onclick = async () => {
      try {
        const data = await call("/leave", { link });
        me = null;
        keep(null);
        update(data);
        welcome({ title: "You’re off the list", text: "Your email address is deleted.", todo: "" });
      } catch (error) {
        $("stuck").textContent = trouble(error);
      }
    };
    show("leave");
    return false;
  }
  try {
    update(await call("/confirm", { link }));
    welcome();
  } catch (error) {
    if (error.reason == "link")
      welcome({
        title: "This link no longer works",
        text: "Sign up again and we’ll send you a new one.",
        todo: "",
      });
    else
      welcome({
        title: "That didn’t work",
        text: "Check your connection and open the link in the email again.",
        todo: "",
      });
    return false;
  }
  return true;
}
addEventListener("hashchange", fromMail);
// Back from another app: a fresh count, and a connection that works again before someone signs up. Not at once: Safari on a
// phone loses what is asked in the first moment.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState == "visible")
    setTimeout(() => call("").then(update, () => undefined), 600);
});
async function start() {
  if (await fromMail()) return;
  const asked = key;
  try {
    const data = await call("");
    if (asked && asked == key && !data.me) keep(null); // the signup is gone: never confirmed, or left the list elsewhere
    update(data);
  } catch {
    draw();
  } // the page goes on without the count
}
start();
