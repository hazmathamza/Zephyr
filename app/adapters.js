// App adapters: known app + known action shape runs semantically (launch,
// type, read back, verify) instead of vision-clicking. Anything unmatched
// falls through to the model. Adapters only for daily apps; never fake a
// result — read-back must match or the adapter reports failure.

// "open Calculator and compute 47 times 83", "calculator 47*83",
// "what is 47 x 83 in calculator", "compute 47+83"
function parseCalculator(input) {
  if (typeof input !== "string") return null;
  let text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/^(?:hey (?:opensky|nimbus|zephyr|halo)[,.]? )/, "")
    .replace(/^(?:please |can you |could you )/, "");
  const mentionsCalc = /\bcalculator\b/.test(text);
  text = text
    .replace(
      /^(?:open|launch|start)(?: up)?(?: the)? calculator(?: app)?(?: and)? /,
      "",
    )
    .replace(/^(?:in|on|using)(?: the)? calculator[,:]? /, "")
    .replace(/ (?:in|on|using)(?: the)? calculator$/, "")
    .replace(/^(?:compute|calculate|work out|what is|what's) /, "")
    .replace(/\btimes\b/g, "*")
    .replace(/\bmultiplied by\b/g, "*")
    .replace(/\bdivided by\b/g, "/")
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/(\d+(?:\.\d+)?)\s*percent of\s*/g, "($1/100)*")
    .replace(/\bpercent\b/g, "%")
    .replace(/square root of\s*/g, "sqrt")
    .replace(/\bsqrt\b/g, "sqrt")
    .replace(/(\d+(?:\.\d+)?)\s*squared/g, "($1^2)")
    .replace(/(\d+(?:\.\d+)?)\s*cubed/g, "($1^3)")
    .replace(/to the power of\s*/g, "^")
    .replace(/\^/g, "^")
    .replace(/(\d)\s*x\s*(\d)/g, "$1*$2")
    .replace(/\s+/g, "");
  if (!/^[\d+\-*/.()^%a-z]+$/.test(text)) return null;
  if (text.replace(/sqrt/g, "").match(/[a-z]/)) return null;
  if (!/\d/.test(text)) return null;
  if (!/[+\-*/^%]/.test(text.slice(1)) && !text.includes("sqrt")) return null;
  // Bare arithmetic without mentioning Calculator still counts: typing it
  // into Calculator is faster and verified, same as the morning prototype.
  void mentionsCalc;
  try {
    const value = evaluate(text);
    if (!Number.isFinite(value)) return null;
    return { expression: text, expected: value };
  } catch {
    return null;
  }
}

// Strict-charset arithmetic only (digits and + - * / . ( )), evaluated by
// hand so nothing else can ever run.
function evaluate(expression) {
  let i = 0;
  const peek = () => expression[i];
  function parseExpression() {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = expression[i++];
      const rhs = parseTerm();
      value = op === "+" ? value + rhs : value - rhs;
    }
    return value;
  }
  function parseTerm() {
    let value = parsePower();
    while (peek() === "*" || peek() === "/") {
      const op = expression[i++];
      const rhs = parsePower();
      value = op === "*" ? value * rhs : value / rhs;
    }
    return value;
  }
  function parsePower() {
    let value = parseFactor();
    if (peek() === "%") {
      i++;
      value = value / 100;
    }
    if (peek() === "^") {
      i++;
      value = Math.pow(value, parsePower());
    }
    return value;
  }
  function parseFactor() {
    if (peek() === "-") {
      i++;
      return -parseFactor();
    }
    if (expression.startsWith("sqrt", i)) {
      i += 4;
      return Math.sqrt(parseFactor());
    }
    if (peek() === "(") {
      i++;
      const value = parseExpression();
      if (peek() !== ")") throw Error("unbalanced");
      i++;
      return value;
    }
    const match = /^\d+(?:\.\d+)?/.exec(expression.slice(i));
    if (!match) throw Error("bad number");
    i += match[0].length;
    return Number(match[0]);
  }
  const value = parseExpression();
  if (i !== expression.length) throw Error("trailing");
  return value;
}

const formatNumber = (value) =>
  Number.isInteger(value)
    ? value.toLocaleString("en-US")
    : String(Math.round(value * 1e10) / 1e10);

module.exports = { parseCalculator, evaluate, formatNumber };
