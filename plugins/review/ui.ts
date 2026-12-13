export function heading(parent: HTMLElement, text: string, count: number) {
  const el = parent.createDiv("botre-review-heading");
  el.createSpan({ text });
  el.createSpan({ text: String(count) });
}

export function button(parent: HTMLElement, text: string, run: () => unknown, key = "", cls = "") {
  const el = parent.createEl("button", { cls, text });
  if (key) el.createEl("kbd", { text: key });
  el.addEventListener("click", (event) => {
    // After a mouse click, keep the shortcuts working instead of leaving focus on the button.
    if (event.detail) el.blur();
    el.closest<HTMLElement>(".botre-review")?.focus({ preventScroll: true });
    void run();
  });
  return el;
}
