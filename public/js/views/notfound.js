import { h } from "../dom.js";
import { stateBlock, linkButton } from "../ui.js";

export function notFoundView(ctx) {
  ctx.root.append(h("h1", { class: "page-title", tabindex: "-1", text: "Page not found" }),
    stateBlock({ title: "We can't find that page", body: "The link may be old.", actions: [linkButton("/", "Go home", "btn-primary"), linkButton("/restaurants", "See restaurants")], iconName: "search" }));
  ctx.setHeading("Page not found");
}
