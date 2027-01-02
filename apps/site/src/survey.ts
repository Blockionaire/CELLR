/** The five questions after signing up. The page asks them, the Worker accepts only these answers, the admin page counts them. */
export interface Question {
  /** The column in the waitlist's table. */
  id: "cellar" | "place" | "tracks" | "phone" | "wish";
  ask: string;
  /** Said once it is answered, above the next question. */
  after: string;
  options: readonly (readonly [id: string, label: string])[];
}

export const QUESTIONS: readonly Question[] = [
  {
    id: "cellar",
    ask: "How many bottles do you have?",
    after: "Good to know.",
    options: [
      ["under-25", "Under 25"],
      ["25-100", "25 to 100"],
      ["over-100", "Over 100"],
    ],
  },
  {
    id: "place",
    ask: "Where do they live?",
    after: "They could do worse.",
    options: [
      ["rack", "In a rack"],
      ["fridge", "In a wine fridge"],
      ["cellar", "In a real cellar"],
      ["everywhere", "All over the house"],
    ],
  },
  {
    id: "tracks",
    ask: "How do you keep track of them now?",
    after: "We can work with that.",
    options: [
      ["head", "In my head"],
      ["notes", "A list or spreadsheet"],
      ["app", "Another app"],
      ["not", "I don’t"],
    ],
  },
  {
    id: "phone",
    ask: "Which phone is in your pocket?",
    after: "Last one.",
    options: [
      ["iphone", "iPhone"],
      ["android", "Android"],
      ["both", "Both, somehow"],
    ],
  },
  {
    id: "wish",
    ask: "What should CELLR do for you first?",
    after: "",
    options: [
      ["when", "Say when to open it"],
      ["find", "Find any bottle fast"],
      ["dinner", "Pick one for dinner"],
      ["worth", "Show what it’s worth"],
    ],
  },
];

/** What kind of wine keeper someone is, by their last answer. */
export const TYPES: Readonly<Record<string, readonly [name: string, text: string]>> = {
  when: ["The Patient One", "You know that the best bottle is the one you waited for."],
  find: ["The Treasure Hunter", "It’s in there somewhere, and you will find it."],
  dinner: ["The Host", "Dinner is at eight, and the right bottle is already open."],
  worth: ["The Collector", "You know what you have, and you’d like to know it exactly."],
};

export type Answers = Partial<Record<Question["id"], string>>;
