import "./site.css";
import "./home/stage.css";
import { startPage } from "./page.ts";

startPage();
void import("./home/stage.tsx").then(({ mountStage }) => mountStage(document.getElementById("stage")!));
