// The signup at the end of a wine guide: the same list as on the front page, without its game, film and survey.
import { call, keepKey, myKey, trouble } from "./api.js";

const join = document.getElementById("join"),
  form = join.querySelector(".wl"),
  done = join.querySelector(".done"),
  input = form.elements.email,
  button = form.querySelector("[data-cta]"),
  err = form.querySelector(".err");

function left({ total, taken }) {
  const spots = Math.max(0, total - taken.length),
    line = join.querySelector(".left"),
    count = document.createElement("b");
  count.textContent = spots;
  line.replaceChildren(
    ...(spots
      ? [count, ` of ${total} founding spots left`]
      : [`All ${total} founding spots are taken`]),
  );
  if (!spots) button.textContent = "Join the waitlist";
}
function say(title, text, link) {
  form.hidden = true;
  done.hidden = false;
  done.querySelector("h3").textContent = title;
  done.querySelector("p").textContent = text;
  const go = done.querySelector("a");
  if (link) {
    go.href = link; // only in the preview, in place of the e-mail
    go.textContent = "Confirm (preview only)";
  }
}
function wrong(text) {
  err.textContent = text;
  input.setAttribute("aria-invalid", "true");
  input.focus();
}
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
    if (data.key) keepKey(data.key);
    left(data);
    const mail = data.mailed
      ? `Tap the link in our email ${data.me?.founder ? "within 48 hours " : ""}to confirm.`
      : "Your place is saved. The confirmation email follows later.";
    if (data.known)
      say("You’re already on the list", "Open the link in our email to see your spot.");
    else
      say(
        data.me.founder
          ? `You’re founder ${data.me.founder} of ${data.total}`
          : "You’re on the waitlist",
        mail,
        data.previewLink,
      );
    done.focus({ preventScroll: true });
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

// The count is only asked for when the signup comes near: most of a guide is read without it.
new IntersectionObserver(
  async ([seen], watch) => {
    if (!seen.isIntersecting) return;
    watch.disconnect();
    try {
      const data = await call("", null, myKey());
      left(data);
      if (data.me)
        say(
          data.me.founder ? `You’re founder ${data.me.founder}` : "You’re on the waitlist",
          data.me.confirmed
            ? "We’ll email you when CELLR is ready."
            : "Tap the link in our email to confirm.",
        );
    } catch {
      /* the form works without the count */
    }
  },
  { rootMargin: "600px" },
).observe(join);
