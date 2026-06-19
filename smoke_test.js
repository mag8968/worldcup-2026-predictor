const fs = require("fs");

const data = fs.readFileSync("worldcup_model_data.js", "utf8");
const app = fs.readFileSync("worldcup_app.js", "utf8");
const elements = new Map();

function makeElement() {
  return {
    innerHTML: "",
    textContent: "",
    disabled: false,
    classList: { add() {}, remove() {} },
    addEventListener() {},
    dataset: {},
    scrollIntoView() {}
  };
}

const document = {
  querySelectorAll() { return []; },
  querySelector() { return makeElement(); },
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  }
};

const window = {};
const localStorage = {
  data: {},
  getItem(key) { return this.data[key] || null; },
  setItem(key, value) { this.data[key] = value; }
};

const run = new Function(
  "window",
  "document",
  "localStorage",
  "confirm",
  "setTimeout",
  "fetch",
  `${data}\n${app}\nreturn {
    officialScores: Object.keys(window.WORLD_CUP_MODEL_DATA.officialScores.group).length + Object.keys(window.WORLD_CUP_MODEL_DATA.officialScores.knockout).length,
    groupsHtml: document.getElementById("groups").innerHTML.length,
    ratingsHtml: document.getElementById("ratings").innerHTML.length,
    knockoutHtml: document.getElementById("knockout").innerHTML.length
  };`
);

const result = run(window, document, localStorage, () => true, () => {}, async () => {
  throw new Error("Network is not used in smoke tests");
});

if (!result.groupsHtml || !result.ratingsHtml || !result.knockoutHtml) {
  throw new Error(`Render smoke test failed: ${JSON.stringify(result)}`);
}

if (result.officialScores < 1) {
  throw new Error("Generated data does not include any official scores.");
}

const groupsHtml = document.getElementById("groups").innerHTML;
if (!groupsHtml.includes("Completed Match Prediction Review") || !groupsHtml.includes("Margin error")) {
  throw new Error("Completed-match prediction review did not render.");
}

const knockoutHtml = document.getElementById("knockout").innerHTML;
if (!knockoutHtml.includes("Match 104")) {
  throw new Error("Knockout projection did not reach the final match.");
}

const finalCard = knockoutHtml.slice(knockoutHtml.indexOf("Match 104"));
if (finalCard.includes("Waiting for earlier result")) {
  throw new Error("Final match exists but is still locked.");
}

console.log(JSON.stringify(result));
