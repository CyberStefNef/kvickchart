import "./site.css";
import { startPage } from "./page.ts";

startPage();
if (document.querySelector("[data-example], [data-block]")) {
  void import("./live.tsx").then(({ startLiveCharts }) => startLiveCharts());
}
