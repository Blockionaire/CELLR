// The few questions after signing up, one at a time. A browser asks them once: after that there is only a quiet link for
// whoever did not finish. The answers go to the list through waitlist.js.
import { QUESTIONS, TYPES } from "../survey.ts";
import { $, EASE, all, calm } from "./dom.js";

const SEEN = "cellr-survey";
const answers = {}; // given in this visit
let seen = false;
try {
  seen = localStorage.getItem(SEEN) !== null;
} catch {
  /* private browsing: then once per visit */
}
function remember() {
  seen = true;
  try {
    localStorage.setItem(SEEN, "1");
  } catch {
    /* as above */
  }
}
const next = () => QUESTIONS.findIndex((q) => !answers[q.id]);
const chips = document.querySelector("#ask .chips"),
  steps = document.querySelector("#ask .steps");

function draw(reply = "") {
  const at = next(),
    q = QUESTIONS[at];
  $("askErr").textContent = "";
  steps.innerHTML = QUESTIONS.map(({ id }) => `<i class="${answers[id] ? "on" : ""}"></i>`).join(
    "",
  );
  $("skip").hidden = !q;
  if (!q) {
    const [name, text] = TYPES[answers.wish];
    $("reply").textContent = "Thank you, that helps. You are";
    $("question").textContent = name;
    chips.replaceChildren();
    $("type").textContent = text;
    return;
  }
  $("type").textContent = "";
  $("reply").textContent =
    reply || `${QUESTIONS.length - at} quick questions to help us build CELLR`;
  $("question").textContent = q.ask;
  chips.replaceChildren(
    ...q.options.map(([id, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => choose(q, id, b);
      return b;
    }),
  );
}
function choose(q, answer, button) {
  if (answers[q.id]) return; // a second tap while the next question comes in
  answers[q.id] = answer;
  button.setAttribute("aria-pressed", "true");
  dispatchEvent(
    new CustomEvent("cellr:answer", {
      detail: {
        question: q.id,
        answer,
        failed(text) {
          delete answers[q.id];
          draw();
          $("askErr").textContent = text;
        },
      },
    }),
  );
  setTimeout(
    () => {
      if (!answers[q.id]) return; // it was not saved, and the question is back
      draw(q.after);
      $("question").focus({ preventScroll: true });
      if (!calm)
        all("#question, #ask .chips, #type", (e) =>
          e.animate(
            [
              { transform: "translateX(18px)", opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
            { duration: 320, easing: EASE },
          ),
        );
    },
    calm ? 0 : 220,
  );
}
/** Called whenever the screen about your spot opens. `known`: what the list has already. */
export function survey(mayAsk, known) {
  Object.assign(answers, known);
  const left = mayAsk && next() >= 0;
  const open = left && !seen;
  $("ask").hidden = !open;
  $("resume").hidden = !left || open;
  if (open) {
    remember();
    draw();
  }
}
$("resume").onclick = () => {
  $("resume").hidden = true;
  $("ask").hidden = false;
  draw();
  $("question").focus({ preventScroll: true });
};
$("skip").onclick = () => {
  $("ask").hidden = true;
  $("resume").hidden = false;
  $("resume").focus({ preventScroll: true });
};
