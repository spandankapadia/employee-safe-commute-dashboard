const assert = require("node:assert/strict");
const { normalizeLevel, renderCityRiskBadges } = require("../utils/renderRiskBadges");

function makeElement(city, className = "escd-risk existing escd-risk-green") {
  const classes = new Set(className.split(/\s+/).filter(Boolean));
  return {
    dataset: { riskFor: city },
    textContent: "",
    attributes: {},
    get className() {
      return Array.from(classes).join(" ");
    },
    set className(value) {
      classes.clear();
      value.split(/\s+/).filter(Boolean).forEach((item) => classes.add(item));
    },
    classList: {
      add: (...items) => items.forEach((item) => classes.add(item)),
      remove: (...items) => items.forEach((item) => classes.delete(item)),
      includes: (item) => classes.has(item),
      [Symbol.iterator]: function* () { yield* classes; }
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
  };
}

const elements = [
  makeElement("mumbai"),
  makeElement("delhi", "escd-risk compact escd-risk-red")
];

global.document = {
  querySelectorAll(selector) {
    assert.equal(selector, "[data-risk-for]");
    return elements;
  }
};

assert.equal(normalizeLevel("red"), "red");
assert.equal(normalizeLevel("purple"), "unavailable");

const result = renderCityRiskBadges({
  mumbai: { riskLevel: "amber", riskLabel: "Amber" },
  delhi: { riskLevel: "purple", riskLabel: "<script>bad</script>" }
});

assert.deepEqual(result, [
  { level: "amber", label: "Amber" },
  { level: "unavailable", label: "<script>bad</script>" }
]);
assert.match(elements[0].className, /\bescd-risk\b/);
assert.match(elements[0].className, /\bescd-risk-amber\b/);
assert.doesNotMatch(elements[0].className, /\bescd-risk-green\b/);
assert.match(elements[1].className, /\bcompact\b/);
assert.match(elements[1].className, /\bescd-risk-unavailable\b/);
assert.equal(elements[1].textContent, "<script>bad</script>");
assert.equal(elements[1].attributes["aria-label"], "delhi commute risk: <script>bad</script>");

delete global.document;

console.log("Reusable city risk badge renderer tests passed");
